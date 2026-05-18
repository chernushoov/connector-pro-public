// ═══════════════════════════════════════════════════════════════
// CONNECTOR 2036 — VERIFICATION FSM
// Shift completion → verification → escrow release.
// NONE → PENDING → PARTIAL → CONFIRMED/REJECTED
// ═══════════════════════════════════════════════════════════════

import { VerificationState } from '../domain/entities';
import { VerificationEvent, SideEffect, TIMEOUTS } from '../domain/events';
import { FSMDefinition, createFSMProcessor, TransitionResult } from './types';

// ─── Context ──────────────────────────────────────────────────

export interface VerificationContext {
  verificationId: string;
  matchId: string;
  jobId: string;
  workerId: string;
  employerId: string;
  signalCount: number;      // how many signals received so far
  requiredSignals: number;   // how many needed for CONFIRMED (default: 2)
  now: number;
}

// ─── FSM Definition ───────────────────────────────────────────

export const verificationFsmDefinition: FSMDefinition<VerificationState, VerificationEvent, VerificationContext> = {
  states: Object.values(VerificationState),
  initialState: VerificationState.NONE,
  terminalStates: [VerificationState.CONFIRMED, VerificationState.REJECTED],
  transitions: [
    // ── NONE → PENDING (shift ended, verification starts) ──
    {
      from: VerificationState.NONE,
      to: VerificationState.PENDING,
      trigger: 'SHIFT_ENDED_START_VERIFICATION',
      guards: [() => true],
      effects: [(ctx, event) => [
        {
          type: 'SET_TIMER',
          timerId: `verification_${ctx.matchId}`,
          matchId: ctx.matchId,
          durationMs: TIMEOUTS.VERIFICATION_WINDOW,
          eventOnExpiry: { type: 'TIMEOUT_VERIFICATION' as any, timestamp: event.timestamp + TIMEOUTS.VERIFICATION_WINDOW },
        },
        {
          type: 'NOTIFY_EMPLOYER',
          employerId: ctx.employerId,
          message: `Shift ended. Confirm worker completion within 24 hours.`,
          tone: 'ORDER',
        },
        {
          type: 'NOTIFY_WORKER',
          workerId: ctx.workerId,
          message: `Shift ended. Awaiting employer verification. Funds in hold.`,
          tone: 'ORDER',
        },
        {
          type: 'APPEND_AUDIT',
          event: {
            actor: 'SYSTEM',
            entityType: 'Verification',
            entityId: ctx.verificationId,
            eventType: 'VERIFICATION_STARTED',
            payload: { matchId: ctx.matchId, deadline: event.timestamp + TIMEOUTS.VERIFICATION_WINDOW },
          },
        },
      ] as SideEffect[]],
    },

    // ── PENDING → PARTIAL (signal received but not enough) ──
    {
      from: VerificationState.PENDING,
      to: VerificationState.PARTIAL,
      trigger: 'SIGNAL_RECEIVED',
      guards: [(ctx) => ctx.signalCount + 1 < ctx.requiredSignals],
      effects: [(ctx, event) => [
        {
          type: 'APPEND_AUDIT',
          event: {
            actor: 'SYSTEM',
            entityType: 'Verification',
            entityId: ctx.verificationId,
            eventType: 'SIGNAL_RECEIVED',
            payload: { signalType: (event as any).signalType, count: ctx.signalCount + 1 },
          },
        },
      ] as SideEffect[]],
    },

    // ── PENDING → CONFIRMED (employer confirms directly) ──
    {
      from: VerificationState.PENDING,
      to: VerificationState.CONFIRMED,
      trigger: 'EMPLOYER_CONFIRM',
      guards: [() => true],
      effects: [(ctx) => [
        {
          type: 'CANCEL_TIMER',
          timerId: `verification_${ctx.matchId}`,
        },
        {
          type: 'NOTIFY_WORKER',
          workerId: ctx.workerId,
          message: `Employer confirmed completion. Funds will be released.`,
          tone: 'CONFIRM',
        },
        {
          type: 'APPEND_AUDIT',
          event: {
            actor: 'EMPLOYER',
            entityType: 'Verification',
            entityId: ctx.verificationId,
            eventType: 'EMPLOYER_CONFIRMED',
            payload: {},
          },
        },
      ] as SideEffect[]],
    },

    // ── PARTIAL → CONFIRMED (enough signals collected) ──
    {
      from: VerificationState.PARTIAL,
      to: VerificationState.CONFIRMED,
      trigger: 'SIGNAL_RECEIVED',
      guards: [(ctx) => ctx.signalCount + 1 >= ctx.requiredSignals],
      effects: [(ctx) => [
        {
          type: 'CANCEL_TIMER',
          timerId: `verification_${ctx.matchId}`,
        },
        {
          type: 'NOTIFY_WORKER',
          workerId: ctx.workerId,
          message: `Verification complete. All signals confirmed.`,
          tone: 'CONFIRM',
        },
        {
          type: 'APPEND_AUDIT',
          event: {
            actor: 'SYSTEM',
            entityType: 'Verification',
            entityId: ctx.verificationId,
            eventType: 'AUTO_CONFIRMED',
            payload: { signalCount: ctx.signalCount + 1 },
          },
        },
      ] as SideEffect[]],
    },

    // ── PARTIAL → CONFIRMED (employer confirms) ──
    {
      from: VerificationState.PARTIAL,
      to: VerificationState.CONFIRMED,
      trigger: 'EMPLOYER_CONFIRM',
      guards: [() => true],
      effects: [(ctx) => [
        {
          type: 'CANCEL_TIMER',
          timerId: `verification_${ctx.matchId}`,
        },
        {
          type: 'APPEND_AUDIT',
          event: {
            actor: 'EMPLOYER',
            entityType: 'Verification',
            entityId: ctx.verificationId,
            eventType: 'EMPLOYER_CONFIRMED_PARTIAL',
            payload: {},
          },
        },
      ] as SideEffect[]],
    },

    // ── PENDING → REJECTED (employer rejects) ──
    {
      from: VerificationState.PENDING,
      to: VerificationState.REJECTED,
      trigger: 'EMPLOYER_REJECT',
      guards: [() => true],
      effects: [(ctx, event) => [
        {
          type: 'CANCEL_TIMER',
          timerId: `verification_${ctx.matchId}`,
        },
        {
          type: 'ESCALATE_DISPUTE',
          matchId: ctx.matchId,
          reason: `Employer rejected verification: ${(event as any).reason}`,
        },
        {
          type: 'NOTIFY_WORKER',
          workerId: ctx.workerId,
          message: `Employer rejected completion. Dispute escalated. Funds remain in hold.`,
          tone: 'WARNING',
        },
        {
          type: 'APPEND_AUDIT',
          event: {
            actor: 'EMPLOYER',
            entityType: 'Verification',
            entityId: ctx.verificationId,
            eventType: 'EMPLOYER_REJECTED',
            payload: { reason: (event as any).reason },
          },
        },
      ] as SideEffect[]],
    },

    // ── PARTIAL → REJECTED (employer rejects even with partial signals) ──
    {
      from: VerificationState.PARTIAL,
      to: VerificationState.REJECTED,
      trigger: 'EMPLOYER_REJECT',
      guards: [() => true],
      effects: [(ctx, event) => [
        {
          type: 'CANCEL_TIMER',
          timerId: `verification_${ctx.matchId}`,
        },
        {
          type: 'ESCALATE_DISPUTE',
          matchId: ctx.matchId,
          reason: `Employer rejected with partial signals: ${(event as any).reason}`,
        },
        {
          type: 'APPEND_AUDIT',
          event: {
            actor: 'EMPLOYER',
            entityType: 'Verification',
            entityId: ctx.verificationId,
            eventType: 'EMPLOYER_REJECTED_PARTIAL',
            payload: { reason: (event as any).reason, signalCount: ctx.signalCount },
          },
        },
      ] as SideEffect[]],
    },

    // ── PENDING → CONFIRMED (timeout → auto-confirm if no employer response) ──
    {
      from: VerificationState.PENDING,
      to: VerificationState.CONFIRMED,
      trigger: 'SYSTEM_AUTO_CONFIRM',
      guards: [() => true],
      effects: [(ctx) => [
        {
          type: 'NOTIFY_EMPLOYER',
          employerId: ctx.employerId,
          message: `Verification window expired. Auto-confirmed in worker's favor.`,
          tone: 'CONSEQUENCE',
        },
        {
          type: 'APPLY_PENALTY',
          subjectType: 'Employer',
          subjectId: ctx.employerId,
          penaltyType: 'LATE_RESPONSE',
          weight: 5,
          ttlMs: 7 * 24 * 60 * 60 * 1000,
        },
        {
          type: 'APPEND_AUDIT',
          event: {
            actor: 'SYSTEM',
            entityType: 'Verification',
            entityId: ctx.verificationId,
            eventType: 'AUTO_CONFIRMED_TIMEOUT',
            payload: {},
          },
        },
      ] as SideEffect[]],
    },

    // ── PARTIAL → CONFIRMED (timeout with partial signals → auto-confirm) ──
    {
      from: VerificationState.PARTIAL,
      to: VerificationState.CONFIRMED,
      trigger: 'SYSTEM_AUTO_CONFIRM',
      guards: [() => true],
      effects: [(ctx) => [
        {
          type: 'NOTIFY_EMPLOYER',
          employerId: ctx.employerId,
          message: `Verification expired with partial signals. Auto-confirmed.`,
          tone: 'CONSEQUENCE',
        },
        {
          type: 'APPEND_AUDIT',
          event: {
            actor: 'SYSTEM',
            entityType: 'Verification',
            entityId: ctx.verificationId,
            eventType: 'AUTO_CONFIRMED_PARTIAL_TIMEOUT',
            payload: { signalCount: ctx.signalCount },
          },
        },
      ] as SideEffect[]],
    },
  ],
};

// ─── Processor ────────────────────────────────────────────────

export const processVerificationEvent = createFSMProcessor(verificationFsmDefinition);

export function transitionVerification(
  currentState: VerificationState,
  event: VerificationEvent,
  context: VerificationContext,
): TransitionResult<VerificationState> {
  return processVerificationEvent(currentState, event, context);
}
