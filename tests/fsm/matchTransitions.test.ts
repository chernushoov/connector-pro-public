// ═══════════════════════════════════════════════════════════════
// CONNECTOR 2036 — MATCH FSM TESTS
// Deterministic. Every transition tested. Every guard verified.
// ═══════════════════════════════════════════════════════════════

import { describe, it, expect } from 'vitest';
import { transitionMatch } from '../../src/fsm/matchFsm';
import {
  MatchState,
  MatchContext,
  Match,
  Job,
  Worker,
  Employer,
  Escrow,
  Verification,
  TrustTier,
  WorkerStatus,
  JobState,
  EscrowState,
  VerificationState,
} from '../../src/domain/entities';
import { MatchEvent, TIMEOUTS } from '../../src/domain/events';

// ─── Test Helpers ─────────────────────────────────────────────

function createWorker(overrides: Partial<Worker> = {}): Worker {
  return {
    id: 'worker_1',
    name: 'Test Worker',
    phone: '+972501234567',
    skills: ['cleaning', 'moving'],
    city: 'Tel Aviv',
    shadow: {
      reliabilityScore: 75,
      latencyScore: 70,
      silenceRatio: 0.1,
      conflictHistoryScore: 80,
      paymentFrictionScore: 80,
      trustTier: TrustTier.SILVER,
    },
    status: WorkerStatus.IDLE,
    createdAt: 1000000,
    ...overrides,
  };
}

function createEmployer(overrides: Partial<Employer> = {}): Employer {
  return {
    id: 'employer_1',
    companyName: 'Test Corp',
    contactPhone: '+972509876543',
    billingStatus: 'active',
    shadow: {
      reliabilityScore: 80,
      latencyScore: 75,
      silenceRatio: 0.05,
      conflictHistoryScore: 90,
      paymentFrictionScore: 85,
      trustTier: TrustTier.GOLD,
    },
    createdAt: 1000000,
    ...overrides,
  };
}

function createJob(overrides: Partial<Job> = {}): Job {
  return {
    id: 'job_1',
    title: 'Warehouse Shift',
    location: { lat: 32.0853, lng: 34.7818, address: 'Tel Aviv' },
    startAt: Date.now() + 3600000, // 1 hour from now
    endAt: Date.now() + 7200000,
    payRate: 50,
    currency: 'ILS',
    requirements: ['cleaning'],
    employerId: 'employer_1',
    state: JobState.OPEN,
    createdAt: 1000000,
    ...overrides,
  };
}

function createMatch(state: MatchState, overrides: Partial<Match> = {}): Match {
  return {
    id: 'match_1',
    jobId: 'job_1',
    workerId: 'worker_1',
    employerId: 'employer_1',
    state,
    reservedUntil: null,
    lockExpiresAt: null,
    settledAt: null,
    createdAt: 1000000,
    ...overrides,
  };
}

function createContext(
  matchState: MatchState,
  overrides: Partial<MatchContext> = {},
): MatchContext {
  const now = Date.now();
  return {
    match: createMatch(matchState),
    job: createJob(),
    worker: createWorker(),
    employer: createEmployer(),
    escrow: null,
    verification: null,
    activePenalties: [],
    now,
    ...overrides,
  };
}

// ─── Tests ────────────────────────────────────────────────────

describe('Match FSM — Happy Path', () => {
  it('CANDIDATE → OBSERVED on SYSTEM_SCORE_PASS', () => {
    const ctx = createContext(MatchState.CANDIDATE);
    const event: MatchEvent = { type: 'SYSTEM_SCORE_PASS', timestamp: ctx.now };

    const result = transitionMatch(ctx, event);

    expect(result.accepted).toBe(true);
    expect(result.toState).toBe(MatchState.OBSERVED);
    expect(result.effects.length).toBeGreaterThan(0);
    expect(result.effects.some(e => e.type === 'APPEND_AUDIT')).toBe(true);
  });

  it('OBSERVED → RESERVED on SYSTEM_AUTO_RESERVE', () => {
    const ctx = createContext(MatchState.OBSERVED);
    const event: MatchEvent = { type: 'SYSTEM_AUTO_RESERVE', timestamp: ctx.now };

    const result = transitionMatch(ctx, event);

    expect(result.accepted).toBe(true);
    expect(result.toState).toBe(MatchState.RESERVED);
    expect(result.effects.some(e => e.type === 'SET_TIMER')).toBe(true);
    expect(result.effects.some(e => e.type === 'NOTIFY_WORKER')).toBe(true);
    expect(result.effects.some(e => e.type === 'UPDATE_MATCH')).toBe(true);
  });

  it('RESERVED → LOCKED on SYSTEM_LOCK_ON_SIGNAL', () => {
    const now = Date.now();
    const ctx = createContext(MatchState.RESERVED, {
      match: createMatch(MatchState.RESERVED, {
        reservedUntil: now + TIMEOUTS.RESERVE_WINDOW,
      }),
      now,
    });
    const event: MatchEvent = { type: 'SYSTEM_LOCK_ON_SIGNAL', timestamp: now };

    const result = transitionMatch(ctx, event);

    expect(result.accepted).toBe(true);
    expect(result.toState).toBe(MatchState.LOCKED);
    expect(result.effects.some(e => e.type === 'CANCEL_TIMER')).toBe(true);
    expect(result.effects.some(e => e.type === 'SET_TIMER')).toBe(true);
    expect(result.effects.some(e => e.type === 'NOTIFY_EMPLOYER')).toBe(true);
  });

  it('LOCKED → ACTIVE on ESCROW_FUNDED', () => {
    const now = Date.now();
    const escrow: Escrow = {
      id: 'escrow_1',
      jobId: 'job_1',
      matchId: 'match_1',
      amount: 500,
      currency: 'ILS',
      state: EscrowState.FUNDED,
      holdReason: null,
      fundedAt: now,
      releasedAt: null,
      createdAt: now,
    };

    const ctx = createContext(MatchState.LOCKED, {
      match: createMatch(MatchState.LOCKED, {
        lockExpiresAt: now + TIMEOUTS.LOCK_WINDOW,
      }),
      escrow,
      now,
    });
    const event: MatchEvent = { type: 'ESCROW_FUNDED', timestamp: now };

    const result = transitionMatch(ctx, event);

    expect(result.accepted).toBe(true);
    expect(result.toState).toBe(MatchState.ACTIVE);
    expect(result.effects.some(e => e.type === 'UPDATE_JOB')).toBe(true);
    expect(result.effects.some(e => e.type === 'NOTIFY_WORKER')).toBe(true);
  });

  it('ACTIVE → VERIFIED on VERIFICATION_CONFIRMED', () => {
    const now = Date.now();
    const verification: Verification = {
      id: 'ver_1',
      jobId: 'job_1',
      matchId: 'match_1',
      workerId: 'worker_1',
      state: VerificationState.CONFIRMED,
      signals: [],
      deadline: now + TIMEOUTS.VERIFICATION_WINDOW,
      completedAt: now,
      createdAt: now,
    };

    const escrow: Escrow = {
      id: 'escrow_1',
      jobId: 'job_1',
      matchId: 'match_1',
      amount: 500,
      currency: 'ILS',
      state: EscrowState.HOLD,
      holdReason: 'shift_in_progress',
      fundedAt: now,
      releasedAt: null,
      createdAt: now,
    };

    const ctx = createContext(MatchState.ACTIVE, { verification, escrow, now });
    const event: MatchEvent = { type: 'VERIFICATION_CONFIRMED', timestamp: now };

    const result = transitionMatch(ctx, event);

    expect(result.accepted).toBe(true);
    expect(result.toState).toBe(MatchState.VERIFIED);
    expect(result.effects.some(e => e.type === 'UPDATE_ESCROW')).toBe(true);
  });

  it('VERIFIED → SETTLED on ESCROW_RELEASE', () => {
    const now = Date.now();
    const escrow: Escrow = {
      id: 'escrow_1',
      jobId: 'job_1',
      matchId: 'match_1',
      amount: 500,
      currency: 'ILS',
      state: EscrowState.RELEASABLE,
      holdReason: null,
      fundedAt: now - 3600000,
      releasedAt: null,
      createdAt: now - 7200000,
    };

    const ctx = createContext(MatchState.VERIFIED, { escrow, now });
    const event: MatchEvent = { type: 'ESCROW_RELEASE', timestamp: now };

    const result = transitionMatch(ctx, event);

    expect(result.accepted).toBe(true);
    expect(result.toState).toBe(MatchState.SETTLED);
    expect(result.effects.some(e => e.type === 'RELEASE_FUNDS')).toBe(true);
    expect(result.effects.some(e => e.type === 'UPDATE_WORKER')).toBe(true);
  });

  it('SETTLED → ARCHIVED on SYSTEM_ARCHIVE', () => {
    const now = Date.now();
    const settledAt = now - 31 * 24 * 60 * 60 * 1000; // 31 days ago

    const ctx = createContext(MatchState.SETTLED, {
      match: createMatch(MatchState.SETTLED, { settledAt }),
      now,
    });
    const event: MatchEvent = { type: 'SYSTEM_ARCHIVE', timestamp: now };

    const result = transitionMatch(ctx, event);

    expect(result.accepted).toBe(true);
    expect(result.toState).toBe(MatchState.ARCHIVED);
  });
});

describe('Match FSM — Timeout & Penalty Paths', () => {
  it('RESERVED → FAILED on TIMEOUT_RESERVED (silence = decline)', () => {
    const now = Date.now();
    const reservedUntil = now - 1000; // expired 1 second ago

    const ctx = createContext(MatchState.RESERVED, {
      match: createMatch(MatchState.RESERVED, { reservedUntil }),
      now,
    });
    const event: MatchEvent = { type: 'TIMEOUT_RESERVED', timestamp: now };

    const result = transitionMatch(ctx, event);

    expect(result.accepted).toBe(true);
    expect(result.toState).toBe(MatchState.FAILED);
    expect(result.effects.some(e => e.type === 'APPLY_PENALTY')).toBe(true);
    expect(result.effects.some(e => e.type === 'RECALCULATE_SHADOW')).toBe(true);

    const penalty = result.effects.find(e => e.type === 'APPLY_PENALTY');
    expect((penalty as any).penaltyType).toBe('SILENCE_AUTO_DECLINE');
    expect((penalty as any).weight).toBe(10);
  });

  it('RESERVED → FAILED on WORKER_MANUAL_DECLINE', () => {
    const now = Date.now();
    const ctx = createContext(MatchState.RESERVED, {
      match: createMatch(MatchState.RESERVED, { reservedUntil: now + 5000 }),
      now,
    });
    const event: MatchEvent = { type: 'WORKER_MANUAL_DECLINE', timestamp: now };

    const result = transitionMatch(ctx, event);

    expect(result.accepted).toBe(true);
    expect(result.toState).toBe(MatchState.FAILED);

    const penalty = result.effects.find(e => e.type === 'APPLY_PENALTY');
    expect((penalty as any).penaltyType).toBe('MANUAL_CANCEL');
    expect((penalty as any).weight).toBe(15);
  });

  it('LOCKED → FAILED on TIMEOUT_LOCKED (employer didn\'t fund)', () => {
    const now = Date.now();
    const lockExpiresAt = now - 1000; // expired

    const ctx = createContext(MatchState.LOCKED, {
      match: createMatch(MatchState.LOCKED, { lockExpiresAt }),
      now,
    });
    const event: MatchEvent = { type: 'TIMEOUT_LOCKED', timestamp: now };

    const result = transitionMatch(ctx, event);

    expect(result.accepted).toBe(true);
    expect(result.toState).toBe(MatchState.FAILED);

    const penalty = result.effects.find(e => e.type === 'APPLY_PENALTY');
    expect((penalty as any).subjectType).toBe('Employer');
    expect((penalty as any).penaltyType).toBe('EMPLOYER_UNFUNDED_LOCK');
  });

  it('LOCKED → FAILED on EMPLOYER_CANCEL', () => {
    const now = Date.now();
    const ctx = createContext(MatchState.LOCKED, {
      match: createMatch(MatchState.LOCKED, { lockExpiresAt: now + 5000 }),
      now,
    });
    const event: MatchEvent = { type: 'EMPLOYER_CANCEL', timestamp: now };

    const result = transitionMatch(ctx, event);

    expect(result.accepted).toBe(true);
    expect(result.toState).toBe(MatchState.FAILED);
    expect(result.effects.some(e => e.type === 'APPLY_PENALTY')).toBe(true);
  });
});

describe('Match FSM — Guard Rejections', () => {
  it('CANDIDATE → OBSERVED rejected if reliability too low', () => {
    const ctx = createContext(MatchState.CANDIDATE, {
      worker: createWorker({
        shadow: {
          reliabilityScore: 40, // below threshold of 60
          latencyScore: 70,
          silenceRatio: 0.1,
          conflictHistoryScore: 80,
          paymentFrictionScore: 80,
          trustTier: TrustTier.BRONZE,
        },
      }),
    });
    const event: MatchEvent = { type: 'SYSTEM_SCORE_PASS', timestamp: ctx.now };

    const result = transitionMatch(ctx, event);

    expect(result.accepted).toBe(false);
    expect(result.toState).toBe(MatchState.CANDIDATE);
  });

  it('OBSERVED → RESERVED rejected if trust tier is BRONZE', () => {
    const ctx = createContext(MatchState.OBSERVED, {
      worker: createWorker({
        shadow: {
          reliabilityScore: 70,
          latencyScore: 70,
          silenceRatio: 0.1,
          conflictHistoryScore: 80,
          paymentFrictionScore: 80,
          trustTier: TrustTier.BRONZE, // not in allowed list
        },
      }),
    });
    const event: MatchEvent = { type: 'SYSTEM_AUTO_RESERVE', timestamp: ctx.now };

    const result = transitionMatch(ctx, event);

    expect(result.accepted).toBe(false);
    expect(result.toState).toBe(MatchState.OBSERVED);
  });

  it('RESERVED → LOCKED rejected if employer billing suspended', () => {
    const now = Date.now();
    const ctx = createContext(MatchState.RESERVED, {
      match: createMatch(MatchState.RESERVED, { reservedUntil: now + TIMEOUTS.RESERVE_WINDOW }),
      employer: createEmployer({ billingStatus: 'suspended' }),
      now,
    });
    const event: MatchEvent = { type: 'SYSTEM_LOCK_ON_SIGNAL', timestamp: now };

    const result = transitionMatch(ctx, event);

    expect(result.accepted).toBe(false);
  });

  it('LOCKED → ACTIVE rejected if escrow not funded', () => {
    const now = Date.now();
    const ctx = createContext(MatchState.LOCKED, {
      match: createMatch(MatchState.LOCKED, { lockExpiresAt: now + TIMEOUTS.LOCK_WINDOW }),
      escrow: null, // no escrow
      now,
    });
    const event: MatchEvent = { type: 'ESCROW_FUNDED', timestamp: now };

    const result = transitionMatch(ctx, event);

    expect(result.accepted).toBe(false);
  });

  it('SETTLED → ARCHIVED rejected if less than 30 days', () => {
    const now = Date.now();
    const settledAt = now - 10 * 24 * 60 * 60 * 1000; // only 10 days ago

    const ctx = createContext(MatchState.SETTLED, {
      match: createMatch(MatchState.SETTLED, { settledAt }),
      now,
    });
    const event: MatchEvent = { type: 'SYSTEM_ARCHIVE', timestamp: now };

    const result = transitionMatch(ctx, event);

    expect(result.accepted).toBe(false);
  });
});

describe('Match FSM — Terminal States', () => {
  it('FAILED is terminal — no transitions out', () => {
    const ctx = createContext(MatchState.FAILED);
    const event: MatchEvent = { type: 'SYSTEM_SCORE_PASS', timestamp: ctx.now };

    const result = transitionMatch(ctx, event);

    expect(result.accepted).toBe(false);
    expect(result.toState).toBe(MatchState.FAILED);
    expect(result.rejectionReason).toContain('terminal');
  });

  it('ARCHIVED is terminal — no transitions out', () => {
    const ctx = createContext(MatchState.ARCHIVED);
    const event: MatchEvent = { type: 'SYSTEM_SCORE_PASS', timestamp: ctx.now };

    const result = transitionMatch(ctx, event);

    expect(result.accepted).toBe(false);
    expect(result.toState).toBe(MatchState.ARCHIVED);
  });
});

describe('Match FSM — Effect Correctness', () => {
  it('RESERVED produces correct timer duration (90 min)', () => {
    const ctx = createContext(MatchState.OBSERVED);
    const event: MatchEvent = { type: 'SYSTEM_AUTO_RESERVE', timestamp: ctx.now };

    const result = transitionMatch(ctx, event);

    const timerEffect = result.effects.find(e => e.type === 'SET_TIMER');
    expect(timerEffect).toBeDefined();
    expect((timerEffect as any).durationMs).toBe(TIMEOUTS.RESERVE_WINDOW);
  });

  it('LOCKED produces correct timer duration (30 min)', () => {
    const now = Date.now();
    const ctx = createContext(MatchState.RESERVED, {
      match: createMatch(MatchState.RESERVED, { reservedUntil: now + TIMEOUTS.RESERVE_WINDOW }),
      now,
    });
    const event: MatchEvent = { type: 'SYSTEM_LOCK_ON_SIGNAL', timestamp: now };

    const result = transitionMatch(ctx, event);

    const timerEffect = result.effects.find(e => e.type === 'SET_TIMER');
    expect(timerEffect).toBeDefined();
    expect((timerEffect as any).durationMs).toBe(TIMEOUTS.LOCK_WINDOW);
  });

  it('SETTLED releases correct amount to worker', () => {
    const now = Date.now();
    const escrow: Escrow = {
      id: 'escrow_1', jobId: 'job_1', matchId: 'match_1',
      amount: 750, currency: 'ILS', state: EscrowState.RELEASABLE,
      holdReason: null, fundedAt: now, releasedAt: null, createdAt: now,
    };

    const ctx = createContext(MatchState.VERIFIED, { escrow, now });
    const event: MatchEvent = { type: 'ESCROW_RELEASE', timestamp: now };

    const result = transitionMatch(ctx, event);

    const releaseEffect = result.effects.find(e => e.type === 'RELEASE_FUNDS');
    expect(releaseEffect).toBeDefined();
    expect((releaseEffect as any).amount).toBe(750);
    expect((releaseEffect as any).toWorkerId).toBe('worker_1');
  });
});
