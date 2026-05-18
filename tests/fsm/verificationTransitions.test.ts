// ═══════════════════════════════════════════════════════════════
// CONNECTOR 2036 — VERIFICATION FSM TESTS
// Deterministic. Every transition tested. Every guard verified.
// ═══════════════════════════════════════════════════════════════

import { describe, it, expect } from 'vitest';
import { transitionVerification } from '../../src/fsm/verificationFsm';
import { VerificationState } from '../../src/domain/entities';
import { VerificationEvent, TIMEOUTS } from '../../src/domain/events';
import { VerificationContext } from '../../src/fsm/verificationFsm';

// ─── Test Helpers ─────────────────────────────────────────────

function createContext(overrides: Partial<VerificationContext> = {}): VerificationContext {
  return {
    verificationId: 'ver_1',
    matchId: 'match_1',
    jobId: 'job_1',
    workerId: 'worker_1',
    employerId: 'employer_1',
    signalCount: 0,
    requiredSignals: 2,
    now: Date.now(),
    ...overrides,
  };
}

// ─── Happy Path: Employer Confirms ───────────────────────────

describe('Verification FSM — Happy Path (Employer Confirms)', () => {
  it('NONE -> PENDING on SHIFT_ENDED_START_VERIFICATION', () => {
    const ctx = createContext();
    const event: VerificationEvent = { type: 'SHIFT_ENDED_START_VERIFICATION', timestamp: ctx.now };

    const result = transitionVerification(VerificationState.NONE, event, ctx);

    expect(result.accepted).toBe(true);
    expect(result.fromState).toBe(VerificationState.NONE);
    expect(result.toState).toBe(VerificationState.PENDING);
    expect(result.effects.length).toBeGreaterThan(0);
  });

  it('PENDING -> CONFIRMED on EMPLOYER_CONFIRM', () => {
    const ctx = createContext();
    const event: VerificationEvent = { type: 'EMPLOYER_CONFIRM', timestamp: ctx.now };

    const result = transitionVerification(VerificationState.PENDING, event, ctx);

    expect(result.accepted).toBe(true);
    expect(result.fromState).toBe(VerificationState.PENDING);
    expect(result.toState).toBe(VerificationState.CONFIRMED);
  });

  it('full happy path NONE -> PENDING -> CONFIRMED', () => {
    const ctx = createContext();

    const step1 = transitionVerification(
      VerificationState.NONE,
      { type: 'SHIFT_ENDED_START_VERIFICATION', timestamp: ctx.now },
      ctx,
    );
    expect(step1.accepted).toBe(true);
    expect(step1.toState).toBe(VerificationState.PENDING);

    const step2 = transitionVerification(
      step1.toState,
      { type: 'EMPLOYER_CONFIRM', timestamp: ctx.now + 1000 },
      ctx,
    );
    expect(step2.accepted).toBe(true);
    expect(step2.toState).toBe(VerificationState.CONFIRMED);
  });
});

// ─── Signal Path ─────────────────────────────────────────────

describe('Verification FSM — Signal Path', () => {
  it('PENDING -> PARTIAL on SIGNAL_RECEIVED when not enough signals', () => {
    const ctx = createContext({ signalCount: 0, requiredSignals: 2 });
    const event: VerificationEvent = {
      type: 'SIGNAL_RECEIVED',
      timestamp: ctx.now,
      signalType: 'geo_checkin',
      value: { lat: 32.0, lng: 34.7 },
    };

    const result = transitionVerification(VerificationState.PENDING, event, ctx);

    expect(result.accepted).toBe(true);
    expect(result.fromState).toBe(VerificationState.PENDING);
    expect(result.toState).toBe(VerificationState.PARTIAL);
  });

  it('PARTIAL -> CONFIRMED on SIGNAL_RECEIVED when signals reach required count', () => {
    const ctx = createContext({ signalCount: 1, requiredSignals: 2 });
    const event: VerificationEvent = {
      type: 'SIGNAL_RECEIVED',
      timestamp: ctx.now,
      signalType: 'photo_proof',
      value: 'photo_url',
    };

    const result = transitionVerification(VerificationState.PARTIAL, event, ctx);

    expect(result.accepted).toBe(true);
    expect(result.fromState).toBe(VerificationState.PARTIAL);
    expect(result.toState).toBe(VerificationState.CONFIRMED);
  });

  it('full signal path NONE -> PENDING -> PARTIAL -> CONFIRMED', () => {
    const now = Date.now();

    // Step 1: NONE -> PENDING
    const ctx1 = createContext({ signalCount: 0, requiredSignals: 2, now });
    const step1 = transitionVerification(
      VerificationState.NONE,
      { type: 'SHIFT_ENDED_START_VERIFICATION', timestamp: now },
      ctx1,
    );
    expect(step1.toState).toBe(VerificationState.PENDING);

    // Step 2: PENDING -> PARTIAL (first signal)
    const ctx2 = createContext({ signalCount: 0, requiredSignals: 2, now: now + 1000 });
    const step2 = transitionVerification(
      VerificationState.PENDING,
      { type: 'SIGNAL_RECEIVED', timestamp: now + 1000, signalType: 'geo_checkin', value: {} },
      ctx2,
    );
    expect(step2.toState).toBe(VerificationState.PARTIAL);

    // Step 3: PARTIAL -> CONFIRMED (second signal meets required count)
    const ctx3 = createContext({ signalCount: 1, requiredSignals: 2, now: now + 2000 });
    const step3 = transitionVerification(
      VerificationState.PARTIAL,
      { type: 'SIGNAL_RECEIVED', timestamp: now + 2000, signalType: 'photo_proof', value: {} },
      ctx3,
    );
    expect(step3.toState).toBe(VerificationState.CONFIRMED);
  });

  it('PARTIAL -> CONFIRMED on EMPLOYER_CONFIRM (employer overrides signals)', () => {
    const ctx = createContext({ signalCount: 1, requiredSignals: 3 });
    const event: VerificationEvent = { type: 'EMPLOYER_CONFIRM', timestamp: ctx.now };

    const result = transitionVerification(VerificationState.PARTIAL, event, ctx);

    expect(result.accepted).toBe(true);
    expect(result.toState).toBe(VerificationState.CONFIRMED);
  });
});

// ─── Rejection Path ──────────────────────────────────────────

describe('Verification FSM — Rejection', () => {
  it('PENDING -> REJECTED on EMPLOYER_REJECT', () => {
    const ctx = createContext();
    const event: VerificationEvent = {
      type: 'EMPLOYER_REJECT',
      timestamp: ctx.now,
      reason: 'Worker did not show up',
    };

    const result = transitionVerification(VerificationState.PENDING, event, ctx);

    expect(result.accepted).toBe(true);
    expect(result.fromState).toBe(VerificationState.PENDING);
    expect(result.toState).toBe(VerificationState.REJECTED);
  });

  it('PENDING -> REJECTED produces CANCEL_TIMER + ESCALATE_DISPUTE + NOTIFY_WORKER + APPEND_AUDIT', () => {
    const ctx = createContext();
    const event: VerificationEvent = {
      type: 'EMPLOYER_REJECT',
      timestamp: ctx.now,
      reason: 'No-show',
    };

    const result = transitionVerification(VerificationState.PENDING, event, ctx);

    expect(result.effects.some(e => e.type === 'CANCEL_TIMER')).toBe(true);
    expect(result.effects.some(e => e.type === 'ESCALATE_DISPUTE')).toBe(true);
    expect(result.effects.some(e => e.type === 'NOTIFY_WORKER')).toBe(true);
    expect(result.effects.some(e => e.type === 'APPEND_AUDIT')).toBe(true);
  });

  it('PARTIAL -> REJECTED on EMPLOYER_REJECT', () => {
    const ctx = createContext({ signalCount: 1, requiredSignals: 3 });
    const event: VerificationEvent = {
      type: 'EMPLOYER_REJECT',
      timestamp: ctx.now,
      reason: 'Incomplete work',
    };

    const result = transitionVerification(VerificationState.PARTIAL, event, ctx);

    expect(result.accepted).toBe(true);
    expect(result.fromState).toBe(VerificationState.PARTIAL);
    expect(result.toState).toBe(VerificationState.REJECTED);
  });

  it('PARTIAL -> REJECTED produces CANCEL_TIMER + ESCALATE_DISPUTE + APPEND_AUDIT', () => {
    const ctx = createContext({ signalCount: 1, requiredSignals: 2 });
    const event: VerificationEvent = {
      type: 'EMPLOYER_REJECT',
      timestamp: ctx.now,
      reason: 'Quality issues',
    };

    const result = transitionVerification(VerificationState.PARTIAL, event, ctx);

    expect(result.effects.some(e => e.type === 'CANCEL_TIMER')).toBe(true);
    expect(result.effects.some(e => e.type === 'ESCALATE_DISPUTE')).toBe(true);
    expect(result.effects.some(e => e.type === 'APPEND_AUDIT')).toBe(true);
  });
});

// ─── Auto-Confirm Timeout Path ───────────────────────────────

describe('Verification FSM — Auto-Confirm Timeout', () => {
  it('PENDING -> CONFIRMED on SYSTEM_AUTO_CONFIRM with APPLY_PENALTY', () => {
    const ctx = createContext();
    const event: VerificationEvent = { type: 'SYSTEM_AUTO_CONFIRM', timestamp: ctx.now };

    const result = transitionVerification(VerificationState.PENDING, event, ctx);

    expect(result.accepted).toBe(true);
    expect(result.toState).toBe(VerificationState.CONFIRMED);

    // Employer penalized for not responding
    const penalty = result.effects.find(e => e.type === 'APPLY_PENALTY');
    expect(penalty).toBeDefined();
    expect((penalty as any).subjectType).toBe('Employer');
    expect((penalty as any).weight).toBe(5);
    expect((penalty as any).ttlMs).toBe(7 * 24 * 60 * 60 * 1000); // 7 days

    expect(result.effects.some(e => e.type === 'NOTIFY_EMPLOYER')).toBe(true);
    expect(result.effects.some(e => e.type === 'APPEND_AUDIT')).toBe(true);
  });

  it('PARTIAL -> CONFIRMED on SYSTEM_AUTO_CONFIRM without penalty', () => {
    const ctx = createContext({ signalCount: 1, requiredSignals: 2 });
    const event: VerificationEvent = { type: 'SYSTEM_AUTO_CONFIRM', timestamp: ctx.now };

    const result = transitionVerification(VerificationState.PARTIAL, event, ctx);

    expect(result.accepted).toBe(true);
    expect(result.toState).toBe(VerificationState.CONFIRMED);

    // No penalty when partial signals existed
    const penalty = result.effects.find(e => e.type === 'APPLY_PENALTY');
    expect(penalty).toBeUndefined();

    expect(result.effects.some(e => e.type === 'NOTIFY_EMPLOYER')).toBe(true);
    expect(result.effects.some(e => e.type === 'APPEND_AUDIT')).toBe(true);
  });
});

// ─── Signal Guard ────────────────────────────────────────────

describe('Verification FSM — Signal Guard', () => {
  it('requiredSignals=2, signalCount=0: PENDING -> PARTIAL (not enough)', () => {
    const ctx = createContext({ signalCount: 0, requiredSignals: 2 });
    const event: VerificationEvent = {
      type: 'SIGNAL_RECEIVED',
      timestamp: ctx.now,
      signalType: 'geo_checkin',
      value: {},
    };

    const result = transitionVerification(VerificationState.PENDING, event, ctx);

    expect(result.accepted).toBe(true);
    expect(result.toState).toBe(VerificationState.PARTIAL);
  });

  it('requiredSignals=2, signalCount=1: PARTIAL -> CONFIRMED (enough)', () => {
    const ctx = createContext({ signalCount: 1, requiredSignals: 2 });
    const event: VerificationEvent = {
      type: 'SIGNAL_RECEIVED',
      timestamp: ctx.now,
      signalType: 'photo_proof',
      value: {},
    };

    const result = transitionVerification(VerificationState.PARTIAL, event, ctx);

    expect(result.accepted).toBe(true);
    expect(result.toState).toBe(VerificationState.CONFIRMED);
  });

  it('requiredSignals=3, signalCount=1: PARTIAL stays PARTIAL-bound (guard blocks CONFIRMED)', () => {
    // With requiredSignals=3 and signalCount=1, signalCount+1=2 < 3
    // But the FSM only has PARTIAL->CONFIRMED for SIGNAL_RECEIVED, so:
    // The guard (signalCount+1 >= requiredSignals) = (2 >= 3) = false, rejected
    const ctx = createContext({ signalCount: 1, requiredSignals: 3 });
    const event: VerificationEvent = {
      type: 'SIGNAL_RECEIVED',
      timestamp: ctx.now,
      signalType: 'time_log',
      value: {},
    };

    const result = transitionVerification(VerificationState.PARTIAL, event, ctx);

    // Guard rejects because 1+1=2 < 3 required
    expect(result.accepted).toBe(false);
    expect(result.toState).toBe(VerificationState.PARTIAL);
  });

  it('requiredSignals=1, signalCount=0: PENDING guard blocks PARTIAL (signalCount+1 >= required)', () => {
    // With requiredSignals=1, signalCount=0: signalCount+1=1 is NOT < 1
    // So the PENDING->PARTIAL guard (signalCount+1 < required) fails
    // The FSM processor finds the first matching transition (PENDING->PARTIAL)
    // and its guard rejects, so the event is rejected
    const ctx = createContext({ signalCount: 0, requiredSignals: 1 });
    const event: VerificationEvent = {
      type: 'SIGNAL_RECEIVED',
      timestamp: ctx.now,
      signalType: 'geo_checkin',
      value: {},
    };

    const result = transitionVerification(VerificationState.PENDING, event, ctx);

    // The FSM uses .find() so it hits PENDING->PARTIAL first, guard fails, result rejected
    expect(result.accepted).toBe(false);
    expect(result.toState).toBe(VerificationState.PENDING);
  });
});

// ─── Terminal States ─────────────────────────────────────────

describe('Verification FSM — Terminal States', () => {
  it('CONFIRMED is terminal — no transitions out', () => {
    const ctx = createContext();
    const events: VerificationEvent[] = [
      { type: 'SHIFT_ENDED_START_VERIFICATION', timestamp: ctx.now },
      { type: 'SIGNAL_RECEIVED', timestamp: ctx.now, signalType: 'geo_checkin', value: {} },
      { type: 'EMPLOYER_CONFIRM', timestamp: ctx.now },
      { type: 'EMPLOYER_REJECT', timestamp: ctx.now, reason: 'test' },
      { type: 'SYSTEM_AUTO_CONFIRM', timestamp: ctx.now },
    ];

    for (const event of events) {
      const result = transitionVerification(VerificationState.CONFIRMED, event, ctx);
      expect(result.accepted).toBe(false);
      expect(result.toState).toBe(VerificationState.CONFIRMED);
      expect(result.rejectionReason).toContain('terminal');
    }
  });

  it('REJECTED is terminal — no transitions out', () => {
    const ctx = createContext();
    const events: VerificationEvent[] = [
      { type: 'SHIFT_ENDED_START_VERIFICATION', timestamp: ctx.now },
      { type: 'SIGNAL_RECEIVED', timestamp: ctx.now, signalType: 'geo_checkin', value: {} },
      { type: 'EMPLOYER_CONFIRM', timestamp: ctx.now },
      { type: 'EMPLOYER_REJECT', timestamp: ctx.now, reason: 'test' },
      { type: 'SYSTEM_AUTO_CONFIRM', timestamp: ctx.now },
    ];

    for (const event of events) {
      const result = transitionVerification(VerificationState.REJECTED, event, ctx);
      expect(result.accepted).toBe(false);
      expect(result.toState).toBe(VerificationState.REJECTED);
      expect(result.rejectionReason).toContain('terminal');
    }
  });
});

// ─── Timer & Effect Correctness ──────────────────────────────

describe('Verification FSM — Timer Effects', () => {
  it('NONE -> PENDING: SET_TIMER has VERIFICATION_WINDOW duration', () => {
    const ctx = createContext();
    const event: VerificationEvent = { type: 'SHIFT_ENDED_START_VERIFICATION', timestamp: ctx.now };

    const result = transitionVerification(VerificationState.NONE, event, ctx);

    const timerEffect = result.effects.find(e => e.type === 'SET_TIMER');
    expect(timerEffect).toBeDefined();
    expect((timerEffect as any).durationMs).toBe(TIMEOUTS.VERIFICATION_WINDOW);
    expect((timerEffect as any).matchId).toBe(ctx.matchId);
  });

  it('NONE -> PENDING: produces SET_TIMER + NOTIFY_EMPLOYER + NOTIFY_WORKER + APPEND_AUDIT', () => {
    const ctx = createContext();
    const event: VerificationEvent = { type: 'SHIFT_ENDED_START_VERIFICATION', timestamp: ctx.now };

    const result = transitionVerification(VerificationState.NONE, event, ctx);

    expect(result.effects.some(e => e.type === 'SET_TIMER')).toBe(true);
    expect(result.effects.some(e => e.type === 'NOTIFY_EMPLOYER')).toBe(true);
    expect(result.effects.some(e => e.type === 'NOTIFY_WORKER')).toBe(true);
    expect(result.effects.some(e => e.type === 'APPEND_AUDIT')).toBe(true);
    expect(result.effects.length).toBe(4);
  });

  it('PENDING -> CONFIRMED (employer): produces CANCEL_TIMER + NOTIFY_WORKER + APPEND_AUDIT', () => {
    const ctx = createContext();
    const event: VerificationEvent = { type: 'EMPLOYER_CONFIRM', timestamp: ctx.now };

    const result = transitionVerification(VerificationState.PENDING, event, ctx);

    expect(result.effects.some(e => e.type === 'CANCEL_TIMER')).toBe(true);
    expect(result.effects.some(e => e.type === 'NOTIFY_WORKER')).toBe(true);
    expect(result.effects.some(e => e.type === 'APPEND_AUDIT')).toBe(true);
    expect(result.effects.length).toBe(3);
  });

  it('PARTIAL -> CONFIRMED (signals): produces CANCEL_TIMER + NOTIFY_WORKER + APPEND_AUDIT', () => {
    const ctx = createContext({ signalCount: 1, requiredSignals: 2 });
    const event: VerificationEvent = {
      type: 'SIGNAL_RECEIVED',
      timestamp: ctx.now,
      signalType: 'photo_proof',
      value: {},
    };

    const result = transitionVerification(VerificationState.PARTIAL, event, ctx);

    expect(result.effects.some(e => e.type === 'CANCEL_TIMER')).toBe(true);
    expect(result.effects.some(e => e.type === 'NOTIFY_WORKER')).toBe(true);
    expect(result.effects.some(e => e.type === 'APPEND_AUDIT')).toBe(true);
    expect(result.effects.length).toBe(3);
  });

  it('PARTIAL -> CONFIRMED (employer): produces CANCEL_TIMER + APPEND_AUDIT', () => {
    const ctx = createContext({ signalCount: 1, requiredSignals: 3 });
    const event: VerificationEvent = { type: 'EMPLOYER_CONFIRM', timestamp: ctx.now };

    const result = transitionVerification(VerificationState.PARTIAL, event, ctx);

    expect(result.effects.some(e => e.type === 'CANCEL_TIMER')).toBe(true);
    expect(result.effects.some(e => e.type === 'APPEND_AUDIT')).toBe(true);
    expect(result.effects.length).toBe(2);
  });

  it('PENDING -> PARTIAL (signal): produces only APPEND_AUDIT', () => {
    const ctx = createContext({ signalCount: 0, requiredSignals: 2 });
    const event: VerificationEvent = {
      type: 'SIGNAL_RECEIVED',
      timestamp: ctx.now,
      signalType: 'geo_checkin',
      value: {},
    };

    const result = transitionVerification(VerificationState.PENDING, event, ctx);

    expect(result.effects.some(e => e.type === 'APPEND_AUDIT')).toBe(true);
    expect(result.effects.length).toBe(1);
  });
});
