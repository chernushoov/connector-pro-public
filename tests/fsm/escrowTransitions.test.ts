// ═══════════════════════════════════════════════════════════════
// CONNECTOR 2036 — ESCROW FSM TESTS
// Deterministic. Every transition tested. Every guard verified.
// Money flow: NOT_FUNDED → FUNDED → HOLD → RELEASABLE → RELEASED
// Alternate paths: DISPUTED, REFUNDED
// ═══════════════════════════════════════════════════════════════

import { describe, it, expect } from 'vitest';
import { transitionEscrow } from '../../src/fsm/escrowFsm';
import { EscrowState } from '../../src/domain/entities';
import { EscrowEvent } from '../../src/domain/events';
import { EscrowContext } from '../../src/fsm/escrowFsm';

// ─── Test Helpers ─────────────────────────────────────────────

function createContext(overrides: Partial<EscrowContext> = {}): EscrowContext {
  return {
    escrowId: 'escrow_1',
    jobId: 'job_1',
    matchId: 'match_1',
    employerId: 'employer_1',
    workerId: 'worker_1',
    amount: 500,
    now: Date.now(),
    ...overrides,
  };
}

// ─── 1. Happy Path ───────────────────────────────────────────

describe('Escrow FSM — Happy Path', () => {
  it('NOT_FUNDED → FUNDED on EMPLOYER_FUND', () => {
    const ctx = createContext();
    const event: EscrowEvent = { type: 'EMPLOYER_FUND', timestamp: ctx.now, amount: 500 };

    const result = transitionEscrow(EscrowState.NOT_FUNDED, event, ctx);

    expect(result.accepted).toBe(true);
    expect(result.fromState).toBe(EscrowState.NOT_FUNDED);
    expect(result.toState).toBe(EscrowState.FUNDED);
    expect(result.effects.length).toBeGreaterThan(0);
  });

  it('FUNDED → HOLD on SYSTEM_HOLD', () => {
    const ctx = createContext();
    const event: EscrowEvent = { type: 'SYSTEM_HOLD', timestamp: ctx.now, reason: 'shift_in_progress' };

    const result = transitionEscrow(EscrowState.FUNDED, event, ctx);

    expect(result.accepted).toBe(true);
    expect(result.fromState).toBe(EscrowState.FUNDED);
    expect(result.toState).toBe(EscrowState.HOLD);
  });

  it('HOLD → RELEASABLE on VERIFICATION_PASSED', () => {
    const ctx = createContext();
    const event: EscrowEvent = { type: 'VERIFICATION_PASSED', timestamp: ctx.now };

    const result = transitionEscrow(EscrowState.HOLD, event, ctx);

    expect(result.accepted).toBe(true);
    expect(result.fromState).toBe(EscrowState.HOLD);
    expect(result.toState).toBe(EscrowState.RELEASABLE);
  });

  it('RELEASABLE → RELEASED on SYSTEM_RELEASE', () => {
    const ctx = createContext();
    const event: EscrowEvent = { type: 'SYSTEM_RELEASE', timestamp: ctx.now };

    const result = transitionEscrow(EscrowState.RELEASABLE, event, ctx);

    expect(result.accepted).toBe(true);
    expect(result.fromState).toBe(EscrowState.RELEASABLE);
    expect(result.toState).toBe(EscrowState.RELEASED);
  });

  it('full happy path: NOT_FUNDED → FUNDED → HOLD → RELEASABLE → RELEASED', () => {
    const ctx = createContext();

    // Step 1: Fund
    const r1 = transitionEscrow(
      EscrowState.NOT_FUNDED,
      { type: 'EMPLOYER_FUND', timestamp: ctx.now, amount: 500 },
      ctx,
    );
    expect(r1.accepted).toBe(true);
    expect(r1.toState).toBe(EscrowState.FUNDED);

    // Step 2: Hold
    const r2 = transitionEscrow(
      r1.toState,
      { type: 'SYSTEM_HOLD', timestamp: ctx.now, reason: 'shift_started' },
      ctx,
    );
    expect(r2.accepted).toBe(true);
    expect(r2.toState).toBe(EscrowState.HOLD);

    // Step 3: Verification passed
    const r3 = transitionEscrow(
      r2.toState,
      { type: 'VERIFICATION_PASSED', timestamp: ctx.now },
      ctx,
    );
    expect(r3.accepted).toBe(true);
    expect(r3.toState).toBe(EscrowState.RELEASABLE);

    // Step 4: Release
    const r4 = transitionEscrow(
      r3.toState,
      { type: 'SYSTEM_RELEASE', timestamp: ctx.now },
      ctx,
    );
    expect(r4.accepted).toBe(true);
    expect(r4.toState).toBe(EscrowState.RELEASED);
  });
});

// ─── 2. Dispute from HOLD ────────────────────────────────────

describe('Escrow FSM — Dispute from HOLD', () => {
  it('HOLD → DISPUTED on DISPUTE_FILED', () => {
    const ctx = createContext();
    const event: EscrowEvent = { type: 'DISPUTE_FILED', timestamp: ctx.now, filedBy: 'Worker' };

    const result = transitionEscrow(EscrowState.HOLD, event, ctx);

    expect(result.accepted).toBe(true);
    expect(result.fromState).toBe(EscrowState.HOLD);
    expect(result.toState).toBe(EscrowState.DISPUTED);
  });

  it('DISPUTED → RELEASED on DISPUTE_RESOLVED_RELEASE (worker wins)', () => {
    const ctx = createContext();
    const event: EscrowEvent = { type: 'DISPUTE_RESOLVED_RELEASE', timestamp: ctx.now };

    const result = transitionEscrow(EscrowState.DISPUTED, event, ctx);

    expect(result.accepted).toBe(true);
    expect(result.fromState).toBe(EscrowState.DISPUTED);
    expect(result.toState).toBe(EscrowState.RELEASED);
  });

  it('DISPUTED → REFUNDED on DISPUTE_RESOLVED_REFUND (employer wins)', () => {
    const ctx = createContext();
    const event: EscrowEvent = { type: 'DISPUTE_RESOLVED_REFUND', timestamp: ctx.now };

    const result = transitionEscrow(EscrowState.DISPUTED, event, ctx);

    expect(result.accepted).toBe(true);
    expect(result.fromState).toBe(EscrowState.DISPUTED);
    expect(result.toState).toBe(EscrowState.REFUNDED);
  });
});

// ─── 3. Pre-shift Dispute ────────────────────────────────────

describe('Escrow FSM — Pre-shift Dispute', () => {
  it('FUNDED → DISPUTED on DISPUTE_FILED (before shift starts)', () => {
    const ctx = createContext();
    const event: EscrowEvent = { type: 'DISPUTE_FILED', timestamp: ctx.now, filedBy: 'Employer' };

    const result = transitionEscrow(EscrowState.FUNDED, event, ctx);

    expect(result.accepted).toBe(true);
    expect(result.fromState).toBe(EscrowState.FUNDED);
    expect(result.toState).toBe(EscrowState.DISPUTED);
    expect(result.effects.some(e => e.type === 'ESCALATE_DISPUTE')).toBe(true);
  });

  it('pre-shift dispute audit records DISPUTED_PRE_SHIFT event type', () => {
    const ctx = createContext();
    const event: EscrowEvent = { type: 'DISPUTE_FILED', timestamp: ctx.now, filedBy: 'Worker' };

    const result = transitionEscrow(EscrowState.FUNDED, event, ctx);

    const auditEffect = result.effects.find(e => e.type === 'APPEND_AUDIT');
    expect(auditEffect).toBeDefined();
    expect((auditEffect as any).event.eventType).toBe('DISPUTED_PRE_SHIFT');
  });
});

// ─── 4. Guard Rejection ──────────────────────────────────────

describe('Escrow FSM — Guard Rejections', () => {
  it('EMPLOYER_FUND with amount=0 is rejected', () => {
    const ctx = createContext();
    const event: EscrowEvent = { type: 'EMPLOYER_FUND', timestamp: ctx.now, amount: 0 };

    const result = transitionEscrow(EscrowState.NOT_FUNDED, event, ctx);

    expect(result.accepted).toBe(false);
    expect(result.toState).toBe(EscrowState.NOT_FUNDED);
    expect(result.effects).toHaveLength(0);
  });

  it('EMPLOYER_FUND with negative amount is rejected', () => {
    const ctx = createContext();
    const event: EscrowEvent = { type: 'EMPLOYER_FUND', timestamp: ctx.now, amount: -100 };

    const result = transitionEscrow(EscrowState.NOT_FUNDED, event, ctx);

    expect(result.accepted).toBe(false);
    expect(result.toState).toBe(EscrowState.NOT_FUNDED);
    expect(result.effects).toHaveLength(0);
  });

  it('EMPLOYER_FUND with amount > 0 is accepted', () => {
    const ctx = createContext();
    const event: EscrowEvent = { type: 'EMPLOYER_FUND', timestamp: ctx.now, amount: 1 };

    const result = transitionEscrow(EscrowState.NOT_FUNDED, event, ctx);

    expect(result.accepted).toBe(true);
    expect(result.toState).toBe(EscrowState.FUNDED);
  });

  it('rejected transition includes rejectionReason', () => {
    const ctx = createContext();
    const event: EscrowEvent = { type: 'EMPLOYER_FUND', timestamp: ctx.now, amount: 0 };

    const result = transitionEscrow(EscrowState.NOT_FUNDED, event, ctx);

    expect(result.accepted).toBe(false);
    expect(result.rejectionReason).toBeDefined();
    expect(result.rejectionReason).toContain('Guard failed');
  });
});

// ─── 5. Terminal States ──────────────────────────────────────

describe('Escrow FSM — Terminal States', () => {
  it('RELEASED is terminal — no transitions out', () => {
    const ctx = createContext();
    const event: EscrowEvent = { type: 'SYSTEM_RELEASE', timestamp: ctx.now };

    const result = transitionEscrow(EscrowState.RELEASED, event, ctx);

    expect(result.accepted).toBe(false);
    expect(result.toState).toBe(EscrowState.RELEASED);
    expect(result.effects).toHaveLength(0);
    expect(result.rejectionReason).toContain('terminal');
  });

  it('REFUNDED is terminal — no transitions out', () => {
    const ctx = createContext();
    const event: EscrowEvent = { type: 'EMPLOYER_FUND', timestamp: ctx.now, amount: 500 };

    const result = transitionEscrow(EscrowState.REFUNDED, event, ctx);

    expect(result.accepted).toBe(false);
    expect(result.toState).toBe(EscrowState.REFUNDED);
    expect(result.effects).toHaveLength(0);
    expect(result.rejectionReason).toContain('terminal');
  });

  it('RELEASED rejects DISPUTE_FILED', () => {
    const ctx = createContext();
    const event: EscrowEvent = { type: 'DISPUTE_FILED', timestamp: ctx.now, filedBy: 'Worker' };

    const result = transitionEscrow(EscrowState.RELEASED, event, ctx);

    expect(result.accepted).toBe(false);
    expect(result.toState).toBe(EscrowState.RELEASED);
  });

  it('REFUNDED rejects SYSTEM_REFUND', () => {
    const ctx = createContext();
    const event: EscrowEvent = { type: 'SYSTEM_REFUND', timestamp: ctx.now, reason: 'duplicate' };

    const result = transitionEscrow(EscrowState.REFUNDED, event, ctx);

    expect(result.accepted).toBe(false);
    expect(result.toState).toBe(EscrowState.REFUNDED);
  });
});

// ─── 6. Invalid Transitions ─────────────────────────────────

describe('Escrow FSM — Invalid Transitions', () => {
  it('NOT_FUNDED does not accept SYSTEM_HOLD', () => {
    const ctx = createContext();
    const event: EscrowEvent = { type: 'SYSTEM_HOLD', timestamp: ctx.now, reason: 'invalid' };

    const result = transitionEscrow(EscrowState.NOT_FUNDED, event, ctx);

    expect(result.accepted).toBe(false);
    expect(result.toState).toBe(EscrowState.NOT_FUNDED);
    expect(result.rejectionReason).toContain('No transition');
  });

  it('NOT_FUNDED does not accept SYSTEM_RELEASE', () => {
    const ctx = createContext();
    const event: EscrowEvent = { type: 'SYSTEM_RELEASE', timestamp: ctx.now };

    const result = transitionEscrow(EscrowState.NOT_FUNDED, event, ctx);

    expect(result.accepted).toBe(false);
    expect(result.toState).toBe(EscrowState.NOT_FUNDED);
  });

  it('NOT_FUNDED does not accept VERIFICATION_PASSED', () => {
    const ctx = createContext();
    const event: EscrowEvent = { type: 'VERIFICATION_PASSED', timestamp: ctx.now };

    const result = transitionEscrow(EscrowState.NOT_FUNDED, event, ctx);

    expect(result.accepted).toBe(false);
    expect(result.toState).toBe(EscrowState.NOT_FUNDED);
  });

  it('FUNDED does not accept SYSTEM_RELEASE', () => {
    const ctx = createContext();
    const event: EscrowEvent = { type: 'SYSTEM_RELEASE', timestamp: ctx.now };

    const result = transitionEscrow(EscrowState.FUNDED, event, ctx);

    expect(result.accepted).toBe(false);
    expect(result.toState).toBe(EscrowState.FUNDED);
  });

  it('FUNDED does not accept VERIFICATION_PASSED', () => {
    const ctx = createContext();
    const event: EscrowEvent = { type: 'VERIFICATION_PASSED', timestamp: ctx.now };

    const result = transitionEscrow(EscrowState.FUNDED, event, ctx);

    expect(result.accepted).toBe(false);
    expect(result.toState).toBe(EscrowState.FUNDED);
  });

  it('HOLD does not accept EMPLOYER_FUND', () => {
    const ctx = createContext();
    const event: EscrowEvent = { type: 'EMPLOYER_FUND', timestamp: ctx.now, amount: 100 };

    const result = transitionEscrow(EscrowState.HOLD, event, ctx);

    expect(result.accepted).toBe(false);
    expect(result.toState).toBe(EscrowState.HOLD);
  });

  it('HOLD does not accept SYSTEM_RELEASE', () => {
    const ctx = createContext();
    const event: EscrowEvent = { type: 'SYSTEM_RELEASE', timestamp: ctx.now };

    const result = transitionEscrow(EscrowState.HOLD, event, ctx);

    expect(result.accepted).toBe(false);
    expect(result.toState).toBe(EscrowState.HOLD);
  });

  it('RELEASABLE does not accept EMPLOYER_FUND', () => {
    const ctx = createContext();
    const event: EscrowEvent = { type: 'EMPLOYER_FUND', timestamp: ctx.now, amount: 100 };

    const result = transitionEscrow(EscrowState.RELEASABLE, event, ctx);

    expect(result.accepted).toBe(false);
    expect(result.toState).toBe(EscrowState.RELEASABLE);
  });

  it('DISPUTED does not accept EMPLOYER_FUND', () => {
    const ctx = createContext();
    const event: EscrowEvent = { type: 'EMPLOYER_FUND', timestamp: ctx.now, amount: 100 };

    const result = transitionEscrow(EscrowState.DISPUTED, event, ctx);

    expect(result.accepted).toBe(false);
    expect(result.toState).toBe(EscrowState.DISPUTED);
  });

  it('DISPUTED does not accept SYSTEM_RELEASE', () => {
    const ctx = createContext();
    const event: EscrowEvent = { type: 'SYSTEM_RELEASE', timestamp: ctx.now };

    const result = transitionEscrow(EscrowState.DISPUTED, event, ctx);

    expect(result.accepted).toBe(false);
    expect(result.toState).toBe(EscrowState.DISPUTED);
  });
});

// ─── 7. Effect Verification ─────────────────────────────────

describe('Escrow FSM — Effect Verification', () => {
  // EMPLOYER_FUND effects
  it('EMPLOYER_FUND produces NOTIFY_WORKER and APPEND_AUDIT', () => {
    const ctx = createContext();
    const event: EscrowEvent = { type: 'EMPLOYER_FUND', timestamp: ctx.now, amount: 750 };

    const result = transitionEscrow(EscrowState.NOT_FUNDED, event, ctx);

    expect(result.effects.some(e => e.type === 'NOTIFY_WORKER')).toBe(true);
    expect(result.effects.some(e => e.type === 'APPEND_AUDIT')).toBe(true);

    const notifyWorker = result.effects.find(e => e.type === 'NOTIFY_WORKER');
    expect((notifyWorker as any).workerId).toBe('worker_1');
    expect((notifyWorker as any).tone).toBe('CONFIRM');
  });

  // SYSTEM_HOLD effects
  it('SYSTEM_HOLD produces APPEND_AUDIT with reason', () => {
    const ctx = createContext();
    const event: EscrowEvent = { type: 'SYSTEM_HOLD', timestamp: ctx.now, reason: 'shift_started' };

    const result = transitionEscrow(EscrowState.FUNDED, event, ctx);

    expect(result.effects).toHaveLength(1);
    expect(result.effects[0].type).toBe('APPEND_AUDIT');
    expect((result.effects[0] as any).event.payload.reason).toBe('shift_started');
  });

  // VERIFICATION_PASSED effects
  it('VERIFICATION_PASSED produces NOTIFY_WORKER and APPEND_AUDIT', () => {
    const ctx = createContext();
    const event: EscrowEvent = { type: 'VERIFICATION_PASSED', timestamp: ctx.now };

    const result = transitionEscrow(EscrowState.HOLD, event, ctx);

    expect(result.effects.some(e => e.type === 'NOTIFY_WORKER')).toBe(true);
    expect(result.effects.some(e => e.type === 'APPEND_AUDIT')).toBe(true);
  });

  // SYSTEM_RELEASE effects (RELEASE_FUNDS)
  it('SYSTEM_RELEASE produces RELEASE_FUNDS with correct amount and workerId', () => {
    const ctx = createContext({ amount: 1200, workerId: 'worker_42' });
    const event: EscrowEvent = { type: 'SYSTEM_RELEASE', timestamp: ctx.now };

    const result = transitionEscrow(EscrowState.RELEASABLE, event, ctx);

    const releaseFunds = result.effects.find(e => e.type === 'RELEASE_FUNDS');
    expect(releaseFunds).toBeDefined();
    expect((releaseFunds as any).escrowId).toBe('escrow_1');
    expect((releaseFunds as any).toWorkerId).toBe('worker_42');
    expect((releaseFunds as any).amount).toBe(1200);
  });

  it('SYSTEM_RELEASE produces NOTIFY_WORKER, NOTIFY_EMPLOYER, and APPEND_AUDIT', () => {
    const ctx = createContext();
    const event: EscrowEvent = { type: 'SYSTEM_RELEASE', timestamp: ctx.now };

    const result = transitionEscrow(EscrowState.RELEASABLE, event, ctx);

    expect(result.effects.some(e => e.type === 'RELEASE_FUNDS')).toBe(true);
    expect(result.effects.some(e => e.type === 'NOTIFY_WORKER')).toBe(true);
    expect(result.effects.some(e => e.type === 'NOTIFY_EMPLOYER')).toBe(true);
    expect(result.effects.some(e => e.type === 'APPEND_AUDIT')).toBe(true);
    expect(result.effects).toHaveLength(4);
  });

  // DISPUTE_FILED from HOLD effects
  it('DISPUTE_FILED from HOLD produces ESCALATE_DISPUTE and APPEND_AUDIT', () => {
    const ctx = createContext();
    const event: EscrowEvent = { type: 'DISPUTE_FILED', timestamp: ctx.now, filedBy: 'Worker' };

    const result = transitionEscrow(EscrowState.HOLD, event, ctx);

    expect(result.effects.some(e => e.type === 'ESCALATE_DISPUTE')).toBe(true);
    expect(result.effects.some(e => e.type === 'APPEND_AUDIT')).toBe(true);

    const escalate = result.effects.find(e => e.type === 'ESCALATE_DISPUTE');
    expect((escalate as any).matchId).toBe('match_1');
    expect((escalate as any).reason).toContain('Worker');
  });

  // DISPUTE_RESOLVED_RELEASE effects (RELEASE_FUNDS)
  it('DISPUTE_RESOLVED_RELEASE produces RELEASE_FUNDS and APPEND_AUDIT', () => {
    const ctx = createContext({ amount: 800 });
    const event: EscrowEvent = { type: 'DISPUTE_RESOLVED_RELEASE', timestamp: ctx.now };

    const result = transitionEscrow(EscrowState.DISPUTED, event, ctx);

    const releaseFunds = result.effects.find(e => e.type === 'RELEASE_FUNDS');
    expect(releaseFunds).toBeDefined();
    expect((releaseFunds as any).amount).toBe(800);
    expect((releaseFunds as any).toWorkerId).toBe('worker_1');
    expect(result.effects.some(e => e.type === 'APPEND_AUDIT')).toBe(true);
  });

  // DISPUTE_RESOLVED_REFUND effects (REFUND_EMPLOYER + APPLY_PENALTY + RECALCULATE_SHADOW)
  it('DISPUTE_RESOLVED_REFUND produces REFUND_EMPLOYER with correct details', () => {
    const ctx = createContext({ amount: 600, employerId: 'employer_77' });
    const event: EscrowEvent = { type: 'DISPUTE_RESOLVED_REFUND', timestamp: ctx.now };

    const result = transitionEscrow(EscrowState.DISPUTED, event, ctx);

    const refund = result.effects.find(e => e.type === 'REFUND_EMPLOYER');
    expect(refund).toBeDefined();
    expect((refund as any).escrowId).toBe('escrow_1');
    expect((refund as any).toEmployerId).toBe('employer_77');
    expect((refund as any).amount).toBe(600);
  });

  it('DISPUTE_RESOLVED_REFUND applies APPLY_PENALTY with weight=25 and 30-day TTL', () => {
    const ctx = createContext({ workerId: 'worker_99' });
    const event: EscrowEvent = { type: 'DISPUTE_RESOLVED_REFUND', timestamp: ctx.now };

    const result = transitionEscrow(EscrowState.DISPUTED, event, ctx);

    const penalty = result.effects.find(e => e.type === 'APPLY_PENALTY');
    expect(penalty).toBeDefined();
    expect((penalty as any).subjectType).toBe('Worker');
    expect((penalty as any).subjectId).toBe('worker_99');
    expect((penalty as any).penaltyType).toBe('DISPUTE_LOST');
    expect((penalty as any).weight).toBe(25);
    expect((penalty as any).ttlMs).toBe(30 * 24 * 60 * 60 * 1000); // 30 days in ms
  });

  it('DISPUTE_RESOLVED_REFUND triggers RECALCULATE_SHADOW for the worker', () => {
    const ctx = createContext({ workerId: 'worker_55' });
    const event: EscrowEvent = { type: 'DISPUTE_RESOLVED_REFUND', timestamp: ctx.now };

    const result = transitionEscrow(EscrowState.DISPUTED, event, ctx);

    const recalc = result.effects.find(e => e.type === 'RECALCULATE_SHADOW');
    expect(recalc).toBeDefined();
    expect((recalc as any).subjectType).toBe('Worker');
    expect((recalc as any).subjectId).toBe('worker_55');
  });

  it('DISPUTE_RESOLVED_REFUND produces exactly 4 effects', () => {
    const ctx = createContext();
    const event: EscrowEvent = { type: 'DISPUTE_RESOLVED_REFUND', timestamp: ctx.now };

    const result = transitionEscrow(EscrowState.DISPUTED, event, ctx);

    expect(result.effects).toHaveLength(4);
    const types = result.effects.map(e => e.type);
    expect(types).toContain('REFUND_EMPLOYER');
    expect(types).toContain('APPLY_PENALTY');
    expect(types).toContain('RECALCULATE_SHADOW');
    expect(types).toContain('APPEND_AUDIT');
  });

  // Audit event correctness
  it('FUNDED audit event records correct actor and payload', () => {
    const ctx = createContext({ escrowId: 'escrow_42', employerId: 'employer_42' });
    const event: EscrowEvent = { type: 'EMPLOYER_FUND', timestamp: ctx.now, amount: 999 };

    const result = transitionEscrow(EscrowState.NOT_FUNDED, event, ctx);

    const audit = result.effects.find(e => e.type === 'APPEND_AUDIT');
    expect(audit).toBeDefined();
    expect((audit as any).event.actor).toBe('EMPLOYER');
    expect((audit as any).event.entityType).toBe('Escrow');
    expect((audit as any).event.entityId).toBe('escrow_42');
    expect((audit as any).event.eventType).toBe('FUNDED');
    expect((audit as any).event.payload.amount).toBe(999);
    expect((audit as any).event.payload.employerId).toBe('employer_42');
  });

  it('DISPUTE_FILED by Employer records EMPLOYER as actor in audit', () => {
    const ctx = createContext();
    const event: EscrowEvent = { type: 'DISPUTE_FILED', timestamp: ctx.now, filedBy: 'Employer' };

    const result = transitionEscrow(EscrowState.HOLD, event, ctx);

    const audit = result.effects.find(e => e.type === 'APPEND_AUDIT');
    expect((audit as any).event.actor).toBe('EMPLOYER');
  });

  it('DISPUTE_FILED by Worker records WORKER as actor in audit', () => {
    const ctx = createContext();
    const event: EscrowEvent = { type: 'DISPUTE_FILED', timestamp: ctx.now, filedBy: 'Worker' };

    const result = transitionEscrow(EscrowState.HOLD, event, ctx);

    const audit = result.effects.find(e => e.type === 'APPEND_AUDIT');
    expect((audit as any).event.actor).toBe('WORKER');
  });
});

// ─── 8. System Cancel (NOT_FUNDED → REFUNDED) ───────────────

describe('Escrow FSM — System Cancel', () => {
  it('NOT_FUNDED → REFUNDED on SYSTEM_REFUND', () => {
    const ctx = createContext();
    const event: EscrowEvent = { type: 'SYSTEM_REFUND', timestamp: ctx.now, reason: 'job_cancelled' };

    const result = transitionEscrow(EscrowState.NOT_FUNDED, event, ctx);

    expect(result.accepted).toBe(true);
    expect(result.fromState).toBe(EscrowState.NOT_FUNDED);
    expect(result.toState).toBe(EscrowState.REFUNDED);
  });

  it('SYSTEM_REFUND produces APPEND_AUDIT with CANCELLED_UNFUNDED event type', () => {
    const ctx = createContext();
    const event: EscrowEvent = { type: 'SYSTEM_REFUND', timestamp: ctx.now, reason: 'employer_no_show' };

    const result = transitionEscrow(EscrowState.NOT_FUNDED, event, ctx);

    expect(result.effects).toHaveLength(1);
    expect(result.effects[0].type).toBe('APPEND_AUDIT');

    const audit = result.effects[0] as any;
    expect(audit.event.actor).toBe('SYSTEM');
    expect(audit.event.entityType).toBe('Escrow');
    expect(audit.event.eventType).toBe('CANCELLED_UNFUNDED');
    expect(audit.event.payload.reason).toBe('employer_no_show');
  });

  it('SYSTEM_REFUND is not accepted from FUNDED state', () => {
    const ctx = createContext();
    const event: EscrowEvent = { type: 'SYSTEM_REFUND', timestamp: ctx.now, reason: 'some_reason' };

    const result = transitionEscrow(EscrowState.FUNDED, event, ctx);

    expect(result.accepted).toBe(false);
    expect(result.toState).toBe(EscrowState.FUNDED);
  });
});
