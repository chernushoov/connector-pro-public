// ═══════════════════════════════════════════════════════════════
// CONNECTOR 2036 — MATCH FSM
// The core state machine. Governs Worker↔Job lifecycle.
// CANDIDATE → OBSERVED → RESERVED → LOCKED → ACTIVE →
// VERIFIED → SETTLED → ARCHIVED
// (with FAILED as absorbing failure state)
// ═══════════════════════════════════════════════════════════════

import { MatchState, MatchContext } from '../domain/entities';
import { MatchEvent, SideEffect, TIMEOUTS } from '../domain/events';
import {
  canTransitionToObserved,
  canTransitionToReserved,
  canTransitionToLocked,
  canTransitionToActive,
  canTransitionToVerified,
  canTransitionToSettled,
  canTransitionToArchived,
  reserveHasTimedOut,
  lockHasTimedOut,
} from '../domain/invariants';
import { FSMDefinition, TransitionDef, createFSMProcessor, TransitionResult } from './types';

// ─── Transition Table ─────────────────────────────────────────

type MatchTransition = TransitionDef<MatchState, MatchEvent, MatchContext>;

const transitions: MatchTransition[] = [
  // ── CANDIDATE → OBSERVED ──
  {
    from: MatchState.CANDIDATE,
    to: MatchState.OBSERVED,
    trigger: 'SYSTEM_SCORE_PASS',
    guards: [(ctx) => canTransitionToObserved(ctx)],
    effects: [(ctx) => [
      {
        type: 'APPEND_AUDIT',
        event: {
          actor: 'SYSTEM',
          entityType: 'Match',
          entityId: ctx.match.id,
          eventType: 'SYSTEM_SCORE_PASS',
          payload: {
            reliabilityScore: ctx.worker.shadow.reliabilityScore,
            jobId: ctx.job.id,
          },
        },
      },
    ]],
  },

  // ── OBSERVED → RESERVED ──
  {
    from: MatchState.OBSERVED,
    to: MatchState.RESERVED,
    trigger: 'SYSTEM_AUTO_RESERVE',
    guards: [(ctx) => canTransitionToReserved(ctx)],
    effects: [(ctx, event) => {
      const reservedUntil = event.timestamp + TIMEOUTS.RESERVE_WINDOW;
      return [
        {
          type: 'UPDATE_MATCH',
          matchId: ctx.match.id,
          updates: { reservedUntil },
        },
        {
          type: 'SET_TIMER',
          timerId: `reserve_${ctx.match.id}`,
          matchId: ctx.match.id,
          durationMs: TIMEOUTS.RESERVE_WINDOW,
          eventOnExpiry: { type: 'TIMEOUT_RESERVED' as const, timestamp: reservedUntil },
        },
        {
          type: 'NOTIFY_WORKER',
          workerId: ctx.worker.id,
          message: `You are reserved for 90 minutes. Presence ping required.`,
          tone: 'ORDER',
        },
        {
          type: 'APPEND_AUDIT',
          event: {
            actor: 'SYSTEM',
            entityType: 'Match',
            entityId: ctx.match.id,
            eventType: 'AUTO_RESERVED',
            payload: { reservedUntil, workerId: ctx.worker.id, jobId: ctx.job.id },
          },
        },
      ] as SideEffect[];
    }],
  },

  // ── RESERVED → LOCKED (worker confirmed presence, employer billing OK) ──
  {
    from: MatchState.RESERVED,
    to: MatchState.LOCKED,
    trigger: 'SYSTEM_LOCK_ON_SIGNAL',
    guards: [(ctx) => canTransitionToLocked(ctx)],
    effects: [(ctx, event) => {
      const lockExpiresAt = event.timestamp + TIMEOUTS.LOCK_WINDOW;
      return [
        {
          type: 'UPDATE_MATCH',
          matchId: ctx.match.id,
          updates: { lockExpiresAt },
        },
        {
          type: 'CANCEL_TIMER',
          timerId: `reserve_${ctx.match.id}`,
        },
        {
          type: 'SET_TIMER',
          timerId: `lock_${ctx.match.id}`,
          matchId: ctx.match.id,
          durationMs: TIMEOUTS.LOCK_WINDOW,
          eventOnExpiry: { type: 'TIMEOUT_LOCKED' as const, timestamp: lockExpiresAt },
        },
        {
          type: 'NOTIFY_EMPLOYER',
          employerId: ctx.employer.id,
          message: `Worker locked. Fund escrow within 30 minutes.`,
          tone: 'ORDER',
        },
        {
          type: 'UPDATE_JOB',
          jobId: ctx.job.id,
          updates: { state: 'LOCKED' },
        },
        {
          type: 'APPEND_AUDIT',
          event: {
            actor: 'SYSTEM',
            entityType: 'Match',
            entityId: ctx.match.id,
            eventType: 'LOCKED',
            payload: { lockExpiresAt },
          },
        },
      ] as SideEffect[];
    }],
  },

  // ── RESERVED → FAILED (timeout — silence = auto-decline) ──
  {
    from: MatchState.RESERVED,
    to: MatchState.FAILED,
    trigger: 'TIMEOUT_RESERVED',
    guards: [(ctx) => reserveHasTimedOut(ctx)],
    effects: [(ctx) => [
      {
        type: 'APPLY_PENALTY',
        subjectType: 'Worker',
        subjectId: ctx.worker.id,
        penaltyType: 'SILENCE_AUTO_DECLINE',
        weight: 10,
        ttlMs: 7 * 24 * 60 * 60 * 1000, // 7 days
      },
      {
        type: 'NOTIFY_WORKER',
        workerId: ctx.worker.id,
        message: `Reservation expired. Silence penalty applied. Availability window reduced.`,
        tone: 'CONSEQUENCE',
      },
      {
        type: 'RECALCULATE_SHADOW',
        subjectType: 'Worker',
        subjectId: ctx.worker.id,
      },
      {
        type: 'APPEND_AUDIT',
        event: {
          actor: 'SYSTEM',
          entityType: 'Match',
          entityId: ctx.match.id,
          eventType: 'RESERVE_TIMEOUT',
          payload: { workerId: ctx.worker.id, penaltyWeight: 10 },
        },
      },
    ] as SideEffect[]],
  },

  // ── RESERVED → FAILED (worker manually declines) ──
  {
    from: MatchState.RESERVED,
    to: MatchState.FAILED,
    trigger: 'WORKER_MANUAL_DECLINE',
    guards: [() => true], // always allowed, but with penalty
    effects: [(ctx) => [
      {
        type: 'APPLY_PENALTY',
        subjectType: 'Worker',
        subjectId: ctx.worker.id,
        penaltyType: 'MANUAL_CANCEL',
        weight: 15,
        ttlMs: 14 * 24 * 60 * 60 * 1000, // 14 days
      },
      {
        type: 'CANCEL_TIMER',
        timerId: `reserve_${ctx.match.id}`,
      },
      {
        type: 'NOTIFY_WORKER',
        workerId: ctx.worker.id,
        message: `Decline recorded. Trust tier impact applied to next 7 offers.`,
        tone: 'CONSEQUENCE',
      },
      {
        type: 'RECALCULATE_SHADOW',
        subjectType: 'Worker',
        subjectId: ctx.worker.id,
      },
      {
        type: 'APPEND_AUDIT',
        event: {
          actor: 'WORKER',
          entityType: 'Match',
          entityId: ctx.match.id,
          eventType: 'MANUAL_DECLINE',
          payload: { workerId: ctx.worker.id },
        },
      },
    ] as SideEffect[]],
  },

  // ── LOCKED → ACTIVE (escrow funded in time) ──
  {
    from: MatchState.LOCKED,
    to: MatchState.ACTIVE,
    trigger: 'ESCROW_FUNDED',
    guards: [(ctx) => canTransitionToActive(ctx)],
    effects: [(ctx) => [
      {
        type: 'CANCEL_TIMER',
        timerId: `lock_${ctx.match.id}`,
      },
      {
        type: 'UPDATE_JOB',
        jobId: ctx.job.id,
        updates: { state: 'IN_PROGRESS' },
      },
      {
        type: 'UPDATE_WORKER',
        workerId: ctx.worker.id,
        updates: { status: 'ACTIVE' },
      },
      {
        type: 'NOTIFY_WORKER',
        workerId: ctx.worker.id,
        message: `Shift started. Escrow funded. Proceed to location.`,
        tone: 'CONFIRM',
      },
      {
        type: 'APPEND_AUDIT',
        event: {
          actor: 'SYSTEM',
          entityType: 'Match',
          entityId: ctx.match.id,
          eventType: 'ACTIVATED',
          payload: { jobId: ctx.job.id, escrowFunded: true },
        },
      },
    ] as SideEffect[]],
  },

  // ── LOCKED → FAILED (employer didn't fund in time) ──
  {
    from: MatchState.LOCKED,
    to: MatchState.FAILED,
    trigger: 'TIMEOUT_LOCKED',
    guards: [(ctx) => lockHasTimedOut(ctx)],
    effects: [(ctx) => [
      {
        type: 'APPLY_PENALTY',
        subjectType: 'Employer',
        subjectId: ctx.employer.id,
        penaltyType: 'EMPLOYER_UNFUNDED_LOCK',
        weight: 20,
        ttlMs: 14 * 24 * 60 * 60 * 1000,
      },
      {
        type: 'UPDATE_WORKER',
        workerId: ctx.worker.id,
        updates: { status: 'IDLE' },
      },
      {
        type: 'UPDATE_JOB',
        jobId: ctx.job.id,
        updates: { state: 'OPEN' },
      },
      {
        type: 'NOTIFY_EMPLOYER',
        employerId: ctx.employer.id,
        message: `Lock expired. Escrow not funded. Penalty applied. Temporary block from locking.`,
        tone: 'CONSEQUENCE',
      },
      {
        type: 'RECALCULATE_SHADOW',
        subjectType: 'Employer',
        subjectId: ctx.employer.id,
      },
      {
        type: 'APPEND_AUDIT',
        event: {
          actor: 'SYSTEM',
          entityType: 'Match',
          entityId: ctx.match.id,
          eventType: 'LOCK_TIMEOUT',
          payload: { employerId: ctx.employer.id, penaltyWeight: 20 },
        },
      },
    ] as SideEffect[]],
  },

  // ── ACTIVE → VERIFIED ──
  {
    from: MatchState.ACTIVE,
    to: MatchState.VERIFIED,
    trigger: 'VERIFICATION_CONFIRMED',
    guards: [(ctx) => canTransitionToVerified(ctx)],
    effects: [(ctx) => [
      {
        type: 'UPDATE_ESCROW',
        escrowId: ctx.escrow!.id,
        updates: { state: 'RELEASABLE' },
      },
      {
        type: 'UPDATE_JOB',
        jobId: ctx.job.id,
        updates: { state: 'AWAITING_VERIFICATION' },
      },
      {
        type: 'NOTIFY_WORKER',
        workerId: ctx.worker.id,
        message: `Verification confirmed. Funds will be released.`,
        tone: 'CONFIRM',
      },
      {
        type: 'APPEND_AUDIT',
        event: {
          actor: 'SYSTEM',
          entityType: 'Match',
          entityId: ctx.match.id,
          eventType: 'VERIFIED',
          payload: { verificationId: ctx.verification!.id },
        },
      },
    ] as SideEffect[]],
  },

  // ── VERIFIED → SETTLED ──
  {
    from: MatchState.VERIFIED,
    to: MatchState.SETTLED,
    trigger: 'ESCROW_RELEASE',
    guards: [(ctx) => canTransitionToSettled(ctx)],
    effects: [(ctx, event) => [
      {
        type: 'RELEASE_FUNDS',
        escrowId: ctx.escrow!.id,
        toWorkerId: ctx.worker.id,
        amount: ctx.escrow!.amount,
      },
      {
        type: 'UPDATE_ESCROW',
        escrowId: ctx.escrow!.id,
        updates: { state: 'RELEASED', releasedAt: event.timestamp },
      },
      {
        type: 'UPDATE_MATCH',
        matchId: ctx.match.id,
        updates: { settledAt: event.timestamp },
      },
      {
        type: 'UPDATE_JOB',
        jobId: ctx.job.id,
        updates: { state: 'PAID_OUT' },
      },
      {
        type: 'UPDATE_WORKER',
        workerId: ctx.worker.id,
        updates: { status: 'IDLE' },
      },
      {
        type: 'NOTIFY_WORKER',
        workerId: ctx.worker.id,
        message: `Payment released. Shift completed.`,
        tone: 'CONFIRM',
      },
      {
        type: 'RECALCULATE_SHADOW',
        subjectType: 'Worker',
        subjectId: ctx.worker.id,
      },
      {
        type: 'APPEND_AUDIT',
        event: {
          actor: 'SYSTEM',
          entityType: 'Match',
          entityId: ctx.match.id,
          eventType: 'SETTLED',
          payload: { amount: ctx.escrow!.amount },
        },
      },
    ] as SideEffect[]],
  },

  // ── SETTLED → ARCHIVED ──
  {
    from: MatchState.SETTLED,
    to: MatchState.ARCHIVED,
    trigger: 'SYSTEM_ARCHIVE',
    guards: [(ctx) => canTransitionToArchived(ctx)],
    effects: [(ctx) => [
      {
        type: 'UPDATE_JOB',
        jobId: ctx.job.id,
        updates: { state: 'CLOSED' },
      },
      {
        type: 'APPEND_AUDIT',
        event: {
          actor: 'SYSTEM',
          entityType: 'Match',
          entityId: ctx.match.id,
          eventType: 'ARCHIVED',
          payload: {},
        },
      },
    ] as SideEffect[]],
  },

  // ── ACTIVE → FAILED (dispute opened) ──
  {
    from: MatchState.ACTIVE,
    to: MatchState.FAILED,
    trigger: 'DISPUTE_OPENED',
    guards: [() => true],
    effects: [(ctx, event) => [
      {
        type: 'UPDATE_ESCROW',
        escrowId: ctx.escrow!.id,
        updates: { state: 'DISPUTED', holdReason: 'Dispute opened' },
      },
      {
        type: 'ESCALATE_DISPUTE',
        matchId: ctx.match.id,
        reason: `Dispute opened by ${(event as any).openedBy}`,
      },
      {
        type: 'APPEND_AUDIT',
        event: {
          actor: (event as any).openedBy === 'Worker' ? 'WORKER' : 'EMPLOYER',
          entityType: 'Match',
          entityId: ctx.match.id,
          eventType: 'DISPUTE_OPENED',
          payload: { openedBy: (event as any).openedBy },
        },
      },
    ] as SideEffect[]],
  },

  // ── LOCKED → FAILED (employer cancels) ──
  {
    from: MatchState.LOCKED,
    to: MatchState.FAILED,
    trigger: 'EMPLOYER_CANCEL',
    guards: [() => true],
    effects: [(ctx) => [
      {
        type: 'APPLY_PENALTY',
        subjectType: 'Employer',
        subjectId: ctx.employer.id,
        penaltyType: 'MANUAL_CANCEL',
        weight: 15,
        ttlMs: 14 * 24 * 60 * 60 * 1000,
      },
      {
        type: 'CANCEL_TIMER',
        timerId: `lock_${ctx.match.id}`,
      },
      {
        type: 'UPDATE_WORKER',
        workerId: ctx.worker.id,
        updates: { status: 'IDLE' },
      },
      {
        type: 'UPDATE_JOB',
        jobId: ctx.job.id,
        updates: { state: 'OPEN' },
      },
      {
        type: 'RECALCULATE_SHADOW',
        subjectType: 'Employer',
        subjectId: ctx.employer.id,
      },
      {
        type: 'APPEND_AUDIT',
        event: {
          actor: 'EMPLOYER',
          entityType: 'Match',
          entityId: ctx.match.id,
          eventType: 'EMPLOYER_CANCEL',
          payload: { employerId: ctx.employer.id },
        },
      },
    ] as SideEffect[]],
  },
];

// ─── FSM Definition ───────────────────────────────────────────

export const matchFsmDefinition: FSMDefinition<MatchState, MatchEvent, MatchContext> = {
  states: Object.values(MatchState),
  initialState: MatchState.CANDIDATE,
  terminalStates: [MatchState.ARCHIVED, MatchState.FAILED],
  transitions,
};

// ─── Processor ────────────────────────────────────────────────

export const processMatchEvent = createFSMProcessor(matchFsmDefinition);

// ─── Convenience ──────────────────────────────────────────────

export function transitionMatch(
  ctx: MatchContext,
  event: MatchEvent,
): TransitionResult<MatchState> {
  return processMatchEvent(ctx.match.state, event, ctx);
}
