// ═══════════════════════════════════════════════════════════════
// CONNECTOR 2036 — ESCROW FSM
// Money is never "yours". System holds, decides, releases.
// NOT_FUNDED → FUNDED → HOLD → RELEASABLE → RELEASED
// (with DISPUTED and REFUNDED as alternate paths)
// ═══════════════════════════════════════════════════════════════

import { EscrowState } from '../domain/entities';
import { EscrowEvent, SideEffect } from '../domain/events';
import { FSMDefinition, createFSMProcessor, TransitionResult } from './types';

// ─── Context ──────────────────────────────────────────────────

export interface EscrowContext {
  escrowId: string;
  jobId: string;
  matchId: string;
  employerId: string;
  workerId: string;
  amount: number;
  now: number;
}

// ─── FSM Definition ───────────────────────────────────────────

export const escrowFsmDefinition: FSMDefinition<EscrowState, EscrowEvent, EscrowContext> = {
  states: Object.values(EscrowState),
  initialState: EscrowState.NOT_FUNDED,
  terminalStates: [EscrowState.RELEASED, EscrowState.REFUNDED],
  transitions: [
    // ── NOT_FUNDED → FUNDED (employer pays) ──
    {
      from: EscrowState.NOT_FUNDED,
      to: EscrowState.FUNDED,
      trigger: 'EMPLOYER_FUND',
      guards: [(ctx, event) => (event as any).amount > 0],
      effects: [(ctx, event) => [
        {
          type: 'NOTIFY_WORKER',
          workerId: ctx.workerId,
          message: `Escrow funded: ${(event as any).amount}. Shift confirmed.`,
          tone: 'CONFIRM',
        },
        {
          type: 'APPEND_AUDIT',
          event: {
            actor: 'EMPLOYER',
            entityType: 'Escrow',
            entityId: ctx.escrowId,
            eventType: 'FUNDED',
            payload: { amount: (event as any).amount, employerId: ctx.employerId },
          },
        },
      ] as SideEffect[]],
    },

    // ── FUNDED → HOLD (shift in progress, funds locked) ──
    {
      from: EscrowState.FUNDED,
      to: EscrowState.HOLD,
      trigger: 'SYSTEM_HOLD',
      guards: [() => true],
      effects: [(ctx, event) => [
        {
          type: 'APPEND_AUDIT',
          event: {
            actor: 'SYSTEM',
            entityType: 'Escrow',
            entityId: ctx.escrowId,
            eventType: 'HOLD',
            payload: { reason: (event as any).reason },
          },
        },
      ] as SideEffect[]],
    },

    // ── HOLD → RELEASABLE (verification passed) ──
    {
      from: EscrowState.HOLD,
      to: EscrowState.RELEASABLE,
      trigger: 'VERIFICATION_PASSED',
      guards: [() => true],
      effects: [(ctx) => [
        {
          type: 'NOTIFY_WORKER',
          workerId: ctx.workerId,
          message: `Verification passed. Funds pending release.`,
          tone: 'CONFIRM',
        },
        {
          type: 'APPEND_AUDIT',
          event: {
            actor: 'SYSTEM',
            entityType: 'Escrow',
            entityId: ctx.escrowId,
            eventType: 'RELEASABLE',
            payload: {},
          },
        },
      ] as SideEffect[]],
    },

    // ── RELEASABLE → RELEASED (system releases to worker) ──
    {
      from: EscrowState.RELEASABLE,
      to: EscrowState.RELEASED,
      trigger: 'SYSTEM_RELEASE',
      guards: [() => true],
      effects: [(ctx) => [
        {
          type: 'RELEASE_FUNDS',
          escrowId: ctx.escrowId,
          toWorkerId: ctx.workerId,
          amount: ctx.amount,
        },
        {
          type: 'NOTIFY_WORKER',
          workerId: ctx.workerId,
          message: `Payment released: ${ctx.amount}. Funds are now yours.`,
          tone: 'CONFIRM',
        },
        {
          type: 'NOTIFY_EMPLOYER',
          employerId: ctx.employerId,
          message: `Payment released to worker. Shift settled.`,
          tone: 'CONFIRM',
        },
        {
          type: 'APPEND_AUDIT',
          event: {
            actor: 'SYSTEM',
            entityType: 'Escrow',
            entityId: ctx.escrowId,
            eventType: 'RELEASED',
            payload: { amount: ctx.amount, toWorkerId: ctx.workerId },
          },
        },
      ] as SideEffect[]],
    },

    // ── HOLD → DISPUTED ──
    {
      from: EscrowState.HOLD,
      to: EscrowState.DISPUTED,
      trigger: 'DISPUTE_FILED',
      guards: [() => true],
      effects: [(ctx, event) => [
        {
          type: 'ESCALATE_DISPUTE',
          matchId: ctx.matchId,
          reason: `Dispute filed by ${(event as any).filedBy}`,
        },
        {
          type: 'APPEND_AUDIT',
          event: {
            actor: (event as any).filedBy === 'Worker' ? 'WORKER' : 'EMPLOYER',
            entityType: 'Escrow',
            entityId: ctx.escrowId,
            eventType: 'DISPUTED',
            payload: { filedBy: (event as any).filedBy },
          },
        },
      ] as SideEffect[]],
    },

    // ── FUNDED → DISPUTED (dispute before shift even starts) ──
    {
      from: EscrowState.FUNDED,
      to: EscrowState.DISPUTED,
      trigger: 'DISPUTE_FILED',
      guards: [() => true],
      effects: [(ctx, event) => [
        {
          type: 'ESCALATE_DISPUTE',
          matchId: ctx.matchId,
          reason: `Pre-shift dispute by ${(event as any).filedBy}`,
        },
        {
          type: 'APPEND_AUDIT',
          event: {
            actor: (event as any).filedBy === 'Worker' ? 'WORKER' : 'EMPLOYER',
            entityType: 'Escrow',
            entityId: ctx.escrowId,
            eventType: 'DISPUTED_PRE_SHIFT',
            payload: { filedBy: (event as any).filedBy },
          },
        },
      ] as SideEffect[]],
    },

    // ── DISPUTED → RELEASED (dispute resolved in worker's favor) ──
    {
      from: EscrowState.DISPUTED,
      to: EscrowState.RELEASED,
      trigger: 'DISPUTE_RESOLVED_RELEASE',
      guards: [() => true],
      effects: [(ctx) => [
        {
          type: 'RELEASE_FUNDS',
          escrowId: ctx.escrowId,
          toWorkerId: ctx.workerId,
          amount: ctx.amount,
        },
        {
          type: 'APPEND_AUDIT',
          event: {
            actor: 'SYSTEM',
            entityType: 'Escrow',
            entityId: ctx.escrowId,
            eventType: 'DISPUTE_RESOLVED_RELEASE',
            payload: { amount: ctx.amount },
          },
        },
      ] as SideEffect[]],
    },

    // ── DISPUTED → REFUNDED (dispute resolved in employer's favor) ──
    {
      from: EscrowState.DISPUTED,
      to: EscrowState.REFUNDED,
      trigger: 'DISPUTE_RESOLVED_REFUND',
      guards: [() => true],
      effects: [(ctx) => [
        {
          type: 'REFUND_EMPLOYER',
          escrowId: ctx.escrowId,
          toEmployerId: ctx.employerId,
          amount: ctx.amount,
        },
        {
          type: 'APPLY_PENALTY',
          subjectType: 'Worker',
          subjectId: ctx.workerId,
          penaltyType: 'DISPUTE_LOST',
          weight: 25,
          ttlMs: 30 * 24 * 60 * 60 * 1000,
        },
        {
          type: 'RECALCULATE_SHADOW',
          subjectType: 'Worker',
          subjectId: ctx.workerId,
        },
        {
          type: 'APPEND_AUDIT',
          event: {
            actor: 'SYSTEM',
            entityType: 'Escrow',
            entityId: ctx.escrowId,
            eventType: 'DISPUTE_RESOLVED_REFUND',
            payload: { amount: ctx.amount, refundedTo: ctx.employerId },
          },
        },
      ] as SideEffect[]],
    },

    // ── NOT_FUNDED → REFUNDED (system cancels before funding) ──
    {
      from: EscrowState.NOT_FUNDED,
      to: EscrowState.REFUNDED,
      trigger: 'SYSTEM_REFUND',
      guards: [() => true],
      effects: [(ctx, event) => [
        {
          type: 'APPEND_AUDIT',
          event: {
            actor: 'SYSTEM',
            entityType: 'Escrow',
            entityId: ctx.escrowId,
            eventType: 'CANCELLED_UNFUNDED',
            payload: { reason: (event as any).reason },
          },
        },
      ] as SideEffect[]],
    },
  ],
};

// ─── Processor ────────────────────────────────────────────────

export const processEscrowEvent = createFSMProcessor(escrowFsmDefinition);

export function transitionEscrow(
  currentState: EscrowState,
  event: EscrowEvent,
  context: EscrowContext,
): TransitionResult<EscrowState> {
  return processEscrowEvent(currentState, event, context);
}
