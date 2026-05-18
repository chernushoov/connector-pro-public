// ═══════════════════════════════════════════════════════════════
// CONNECTOR 2036 — JOB FSM TESTS
// Deterministic. Every transition tested. Every effect verified.
// ═══════════════════════════════════════════════════════════════

import { describe, it, expect } from 'vitest';
import { transitionJob } from '../../src/fsm/jobFsm';
import { JobState } from '../../src/domain/entities';
import { JobEvent } from '../../src/domain/events';
import { JobContext } from '../../src/fsm/jobFsm';

// ─── Constants ───────────────────────────────────────────────

const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;

// ─── Test Helpers ────────────────────────────────────────────

function createContext(overrides: Partial<JobContext> = {}): JobContext {
  return {
    jobId: 'job_1',
    employerId: 'employer_1',
    now: Date.now(),
    ...overrides,
  };
}

function makeEvent<T extends JobEvent['type']>(
  type: T,
  timestamp?: number,
): Extract<JobEvent, { type: T }> {
  return { type, timestamp: timestamp ?? Date.now() } as Extract<JobEvent, { type: T }>;
}

// ─── 1. Happy Path ───────────────────────────────────────────

describe('Job FSM — Happy Path', () => {
  it('DRAFT → OPEN on EMPLOYER_PUBLISH', () => {
    const ctx = createContext();
    const result = transitionJob(JobState.DRAFT, makeEvent('EMPLOYER_PUBLISH'), ctx);

    expect(result.accepted).toBe(true);
    expect(result.fromState).toBe(JobState.DRAFT);
    expect(result.toState).toBe(JobState.OPEN);
    expect(result.effects.length).toBeGreaterThan(0);
  });

  it('OPEN → RESERVING on SYSTEM_START_RESERVING', () => {
    const ctx = createContext();
    const result = transitionJob(JobState.OPEN, makeEvent('SYSTEM_START_RESERVING'), ctx);

    expect(result.accepted).toBe(true);
    expect(result.fromState).toBe(JobState.OPEN);
    expect(result.toState).toBe(JobState.RESERVING);
  });

  it('RESERVING → LOCKED on MATCH_LOCKED', () => {
    const ctx = createContext();
    const result = transitionJob(JobState.RESERVING, makeEvent('MATCH_LOCKED'), ctx);

    expect(result.accepted).toBe(true);
    expect(result.fromState).toBe(JobState.RESERVING);
    expect(result.toState).toBe(JobState.LOCKED);
  });

  it('LOCKED → IN_PROGRESS on SHIFT_STARTED', () => {
    const ctx = createContext();
    const result = transitionJob(JobState.LOCKED, makeEvent('SHIFT_STARTED'), ctx);

    expect(result.accepted).toBe(true);
    expect(result.fromState).toBe(JobState.LOCKED);
    expect(result.toState).toBe(JobState.IN_PROGRESS);
  });

  it('IN_PROGRESS → AWAITING_VERIFICATION on SHIFT_ENDED', () => {
    const ctx = createContext();
    const result = transitionJob(JobState.IN_PROGRESS, makeEvent('SHIFT_ENDED'), ctx);

    expect(result.accepted).toBe(true);
    expect(result.fromState).toBe(JobState.IN_PROGRESS);
    expect(result.toState).toBe(JobState.AWAITING_VERIFICATION);
  });

  it('AWAITING_VERIFICATION → PAID_OUT on PAYMENT_RELEASED', () => {
    const ctx = createContext();
    const result = transitionJob(
      JobState.AWAITING_VERIFICATION,
      makeEvent('PAYMENT_RELEASED'),
      ctx,
    );

    expect(result.accepted).toBe(true);
    expect(result.fromState).toBe(JobState.AWAITING_VERIFICATION);
    expect(result.toState).toBe(JobState.PAID_OUT);
  });

  it('PAID_OUT → CLOSED on SYSTEM_CLOSE', () => {
    const ctx = createContext();
    const result = transitionJob(JobState.PAID_OUT, makeEvent('SYSTEM_CLOSE'), ctx);

    expect(result.accepted).toBe(true);
    expect(result.fromState).toBe(JobState.PAID_OUT);
    expect(result.toState).toBe(JobState.CLOSED);
  });

  it('full lifecycle: DRAFT through CLOSED in sequence', () => {
    const ctx = createContext();

    const steps: Array<{ from: JobState; event: JobEvent['type']; to: JobState }> = [
      { from: JobState.DRAFT, event: 'EMPLOYER_PUBLISH', to: JobState.OPEN },
      { from: JobState.OPEN, event: 'SYSTEM_START_RESERVING', to: JobState.RESERVING },
      { from: JobState.RESERVING, event: 'MATCH_LOCKED', to: JobState.LOCKED },
      { from: JobState.LOCKED, event: 'SHIFT_STARTED', to: JobState.IN_PROGRESS },
      { from: JobState.IN_PROGRESS, event: 'SHIFT_ENDED', to: JobState.AWAITING_VERIFICATION },
      { from: JobState.AWAITING_VERIFICATION, event: 'PAYMENT_RELEASED', to: JobState.PAID_OUT },
      { from: JobState.PAID_OUT, event: 'SYSTEM_CLOSE', to: JobState.CLOSED },
    ];

    let currentState = JobState.DRAFT;
    for (const step of steps) {
      const result = transitionJob(currentState, makeEvent(step.event), ctx);
      expect(result.accepted).toBe(true);
      expect(result.fromState).toBe(step.from);
      expect(result.toState).toBe(step.to);
      currentState = result.toState;
    }

    expect(currentState).toBe(JobState.CLOSED);
  });
});

// ─── 2. Cancellation ────────────────────────────────────────

describe('Job FSM — Cancellation', () => {
  it('OPEN → CLOSED on EMPLOYER_CANCEL', () => {
    const ctx = createContext();
    const result = transitionJob(JobState.OPEN, makeEvent('EMPLOYER_CANCEL'), ctx);

    expect(result.accepted).toBe(true);
    expect(result.fromState).toBe(JobState.OPEN);
    expect(result.toState).toBe(JobState.CLOSED);
  });

  it('OPEN → CLOSED produces APPEND_AUDIT effect with CANCELLED event type', () => {
    const ctx = createContext({ jobId: 'job_42', employerId: 'emp_7' });
    const result = transitionJob(JobState.OPEN, makeEvent('EMPLOYER_CANCEL'), ctx);

    const auditEffect = result.effects.find(e => e.type === 'APPEND_AUDIT');
    expect(auditEffect).toBeDefined();
    expect(auditEffect!.type).toBe('APPEND_AUDIT');

    if (auditEffect!.type === 'APPEND_AUDIT') {
      expect(auditEffect!.event.actor).toBe('EMPLOYER');
      expect(auditEffect!.event.entityType).toBe('Job');
      expect(auditEffect!.event.entityId).toBe('job_42');
      expect(auditEffect!.event.eventType).toBe('CANCELLED');
    }
  });

  it('RESERVING → CLOSED on EMPLOYER_CANCEL', () => {
    const ctx = createContext();
    const result = transitionJob(JobState.RESERVING, makeEvent('EMPLOYER_CANCEL'), ctx);

    expect(result.accepted).toBe(true);
    expect(result.fromState).toBe(JobState.RESERVING);
    expect(result.toState).toBe(JobState.CLOSED);
  });

  it('RESERVING → CLOSED applies APPLY_PENALTY with correct parameters', () => {
    const ctx = createContext({ employerId: 'emp_penalty' });
    const result = transitionJob(JobState.RESERVING, makeEvent('EMPLOYER_CANCEL'), ctx);

    const penaltyEffect = result.effects.find(e => e.type === 'APPLY_PENALTY');
    expect(penaltyEffect).toBeDefined();

    if (penaltyEffect!.type === 'APPLY_PENALTY') {
      expect(penaltyEffect!.subjectType).toBe('Employer');
      expect(penaltyEffect!.subjectId).toBe('emp_penalty');
      expect(penaltyEffect!.penaltyType).toBe('MANUAL_CANCEL');
      expect(penaltyEffect!.weight).toBe(10);
      expect(penaltyEffect!.ttlMs).toBe(SEVEN_DAYS_MS);
    }
  });

  it('RESERVING → CLOSED produces both APPLY_PENALTY and APPEND_AUDIT', () => {
    const ctx = createContext();
    const result = transitionJob(JobState.RESERVING, makeEvent('EMPLOYER_CANCEL'), ctx);

    const effectTypes = result.effects.map(e => e.type);
    expect(effectTypes).toContain('APPLY_PENALTY');
    expect(effectTypes).toContain('APPEND_AUDIT');
    expect(result.effects.length).toBe(2);
  });

  it('RESERVING cancel audit has CANCELLED_DURING_RESERVING event type', () => {
    const ctx = createContext({ jobId: 'job_res' });
    const result = transitionJob(JobState.RESERVING, makeEvent('EMPLOYER_CANCEL'), ctx);

    const auditEffect = result.effects.find(e => e.type === 'APPEND_AUDIT');
    expect(auditEffect).toBeDefined();

    if (auditEffect!.type === 'APPEND_AUDIT') {
      expect(auditEffect!.event.actor).toBe('EMPLOYER');
      expect(auditEffect!.event.entityId).toBe('job_res');
      expect(auditEffect!.event.eventType).toBe('CANCELLED_DURING_RESERVING');
    }
  });
});

// ─── 3. Invalid Transitions ─────────────────────────────────

describe('Job FSM — Invalid Transitions', () => {
  it('DRAFT rejects SHIFT_STARTED (wrong event for state)', () => {
    const ctx = createContext();
    const result = transitionJob(JobState.DRAFT, makeEvent('SHIFT_STARTED'), ctx);

    expect(result.accepted).toBe(false);
    expect(result.toState).toBe(JobState.DRAFT);
    expect(result.effects).toHaveLength(0);
  });

  it('DRAFT rejects EMPLOYER_CANCEL (no cancel from DRAFT)', () => {
    const ctx = createContext();
    const result = transitionJob(JobState.DRAFT, makeEvent('EMPLOYER_CANCEL'), ctx);

    expect(result.accepted).toBe(false);
    expect(result.toState).toBe(JobState.DRAFT);
  });

  it('OPEN rejects SHIFT_ENDED (skip ahead not allowed)', () => {
    const ctx = createContext();
    const result = transitionJob(JobState.OPEN, makeEvent('SHIFT_ENDED'), ctx);

    expect(result.accepted).toBe(false);
    expect(result.toState).toBe(JobState.OPEN);
  });

  it('RESERVING rejects EMPLOYER_PUBLISH (backward transition)', () => {
    const ctx = createContext();
    const result = transitionJob(JobState.RESERVING, makeEvent('EMPLOYER_PUBLISH'), ctx);

    expect(result.accepted).toBe(false);
    expect(result.toState).toBe(JobState.RESERVING);
  });

  it('LOCKED rejects SYSTEM_CLOSE (skip to terminal)', () => {
    const ctx = createContext();
    const result = transitionJob(JobState.LOCKED, makeEvent('SYSTEM_CLOSE'), ctx);

    expect(result.accepted).toBe(false);
    expect(result.toState).toBe(JobState.LOCKED);
  });

  it('IN_PROGRESS rejects EMPLOYER_CANCEL (no cancel mid-shift)', () => {
    const ctx = createContext();
    const result = transitionJob(JobState.IN_PROGRESS, makeEvent('EMPLOYER_CANCEL'), ctx);

    expect(result.accepted).toBe(false);
    expect(result.toState).toBe(JobState.IN_PROGRESS);
  });

  it('AWAITING_VERIFICATION rejects SHIFT_STARTED (wrong direction)', () => {
    const ctx = createContext();
    const result = transitionJob(
      JobState.AWAITING_VERIFICATION,
      makeEvent('SHIFT_STARTED'),
      ctx,
    );

    expect(result.accepted).toBe(false);
    expect(result.toState).toBe(JobState.AWAITING_VERIFICATION);
  });

  it('PAID_OUT rejects EMPLOYER_CANCEL (too late to cancel)', () => {
    const ctx = createContext();
    const result = transitionJob(JobState.PAID_OUT, makeEvent('EMPLOYER_CANCEL'), ctx);

    expect(result.accepted).toBe(false);
    expect(result.toState).toBe(JobState.PAID_OUT);
  });

  it('rejected transitions always produce zero effects', () => {
    const ctx = createContext();
    const invalidPairs: Array<{ state: JobState; event: JobEvent['type'] }> = [
      { state: JobState.DRAFT, event: 'SYSTEM_CLOSE' },
      { state: JobState.OPEN, event: 'PAYMENT_RELEASED' },
      { state: JobState.LOCKED, event: 'EMPLOYER_PUBLISH' },
      { state: JobState.IN_PROGRESS, event: 'MATCH_LOCKED' },
    ];

    for (const { state, event } of invalidPairs) {
      const result = transitionJob(state, makeEvent(event), ctx);
      expect(result.accepted).toBe(false);
      expect(result.effects).toHaveLength(0);
    }
  });
});

// ─── 4. Terminal State ───────────────────────────────────────

describe('Job FSM — Terminal State', () => {
  const allEventTypes: JobEvent['type'][] = [
    'EMPLOYER_PUBLISH',
    'SYSTEM_START_RESERVING',
    'MATCH_LOCKED',
    'SHIFT_STARTED',
    'SHIFT_ENDED',
    'PAYMENT_RELEASED',
    'SYSTEM_CLOSE',
    'EMPLOYER_CANCEL',
  ];

  it('CLOSED rejects all event types', () => {
    const ctx = createContext();

    for (const eventType of allEventTypes) {
      const result = transitionJob(JobState.CLOSED, makeEvent(eventType), ctx);

      expect(result.accepted).toBe(false);
      expect(result.fromState).toBe(JobState.CLOSED);
      expect(result.toState).toBe(JobState.CLOSED);
      expect(result.effects).toHaveLength(0);
    }
  });

  it('CLOSED rejection reason mentions terminal', () => {
    const ctx = createContext();
    const result = transitionJob(JobState.CLOSED, makeEvent('EMPLOYER_PUBLISH'), ctx);

    expect(result.accepted).toBe(false);
    expect(result.rejectionReason).toBeDefined();
    expect(result.rejectionReason).toContain('terminal');
  });
});

// ─── 5. Effects ──────────────────────────────────────────────

describe('Job FSM — Effects', () => {
  it('every accepted transition produces at least one APPEND_AUDIT effect', () => {
    const ctx = createContext();

    const validTransitions: Array<{ from: JobState; event: JobEvent['type'] }> = [
      { from: JobState.DRAFT, event: 'EMPLOYER_PUBLISH' },
      { from: JobState.OPEN, event: 'SYSTEM_START_RESERVING' },
      { from: JobState.RESERVING, event: 'MATCH_LOCKED' },
      { from: JobState.LOCKED, event: 'SHIFT_STARTED' },
      { from: JobState.IN_PROGRESS, event: 'SHIFT_ENDED' },
      { from: JobState.AWAITING_VERIFICATION, event: 'PAYMENT_RELEASED' },
      { from: JobState.PAID_OUT, event: 'SYSTEM_CLOSE' },
      { from: JobState.OPEN, event: 'EMPLOYER_CANCEL' },
      { from: JobState.RESERVING, event: 'EMPLOYER_CANCEL' },
    ];

    for (const { from, event } of validTransitions) {
      const result = transitionJob(from, makeEvent(event), ctx);
      expect(result.accepted).toBe(true);

      const hasAudit = result.effects.some(e => e.type === 'APPEND_AUDIT');
      expect(hasAudit).toBe(true);
    }
  });

  it('EMPLOYER_PUBLISH effect contains correct audit payload', () => {
    const ctx = createContext({ jobId: 'job_publish', employerId: 'emp_pub' });
    const result = transitionJob(JobState.DRAFT, makeEvent('EMPLOYER_PUBLISH'), ctx);

    expect(result.effects).toHaveLength(1);
    const audit = result.effects[0];
    expect(audit.type).toBe('APPEND_AUDIT');

    if (audit.type === 'APPEND_AUDIT') {
      expect(audit.event.actor).toBe('EMPLOYER');
      expect(audit.event.entityType).toBe('Job');
      expect(audit.event.entityId).toBe('job_publish');
      expect(audit.event.eventType).toBe('PUBLISHED');
      expect(audit.event.payload).toEqual({ employerId: 'emp_pub' });
    }
  });

  it('SYSTEM_START_RESERVING effect has SYSTEM actor', () => {
    const ctx = createContext({ jobId: 'job_res_start' });
    const result = transitionJob(JobState.OPEN, makeEvent('SYSTEM_START_RESERVING'), ctx);

    const audit = result.effects.find(e => e.type === 'APPEND_AUDIT');
    expect(audit).toBeDefined();

    if (audit!.type === 'APPEND_AUDIT') {
      expect(audit!.event.actor).toBe('SYSTEM');
      expect(audit!.event.entityId).toBe('job_res_start');
      expect(audit!.event.eventType).toBe('RESERVING_STARTED');
    }
  });

  it('RESERVING cancel produces APPLY_PENALTY with weight=10 and ttlMs=7 days', () => {
    const ctx = createContext({ employerId: 'emp_pen' });
    const result = transitionJob(JobState.RESERVING, makeEvent('EMPLOYER_CANCEL'), ctx);

    const penalty = result.effects.find(e => e.type === 'APPLY_PENALTY');
    expect(penalty).toBeDefined();

    if (penalty!.type === 'APPLY_PENALTY') {
      expect(penalty!.weight).toBe(10);
      expect(penalty!.ttlMs).toBe(SEVEN_DAYS_MS);
      expect(penalty!.subjectType).toBe('Employer');
      expect(penalty!.subjectId).toBe('emp_pen');
      expect(penalty!.penaltyType).toBe('MANUAL_CANCEL');
    }
  });

  it('OPEN cancel has only APPEND_AUDIT (no penalty)', () => {
    const ctx = createContext();
    const result = transitionJob(JobState.OPEN, makeEvent('EMPLOYER_CANCEL'), ctx);

    expect(result.effects).toHaveLength(1);
    expect(result.effects[0].type).toBe('APPEND_AUDIT');
    expect(result.effects.some(e => e.type === 'APPLY_PENALTY')).toBe(false);
  });

  it('RESERVING cancel has exactly 2 effects in correct order (penalty first, audit second)', () => {
    const ctx = createContext();
    const result = transitionJob(JobState.RESERVING, makeEvent('EMPLOYER_CANCEL'), ctx);

    expect(result.effects).toHaveLength(2);
    expect(result.effects[0].type).toBe('APPLY_PENALTY');
    expect(result.effects[1].type).toBe('APPEND_AUDIT');
  });

  it('context jobId is threaded into all audit effects', () => {
    const ctx = createContext({ jobId: 'job_thread_test' });

    const transitions: Array<{ from: JobState; event: JobEvent['type'] }> = [
      { from: JobState.DRAFT, event: 'EMPLOYER_PUBLISH' },
      { from: JobState.OPEN, event: 'SYSTEM_START_RESERVING' },
      { from: JobState.RESERVING, event: 'MATCH_LOCKED' },
      { from: JobState.LOCKED, event: 'SHIFT_STARTED' },
      { from: JobState.IN_PROGRESS, event: 'SHIFT_ENDED' },
      { from: JobState.AWAITING_VERIFICATION, event: 'PAYMENT_RELEASED' },
      { from: JobState.PAID_OUT, event: 'SYSTEM_CLOSE' },
    ];

    for (const { from, event } of transitions) {
      const result = transitionJob(from, makeEvent(event), ctx);
      const audits = result.effects.filter(e => e.type === 'APPEND_AUDIT');

      for (const audit of audits) {
        if (audit.type === 'APPEND_AUDIT') {
          expect(audit.event.entityId).toBe('job_thread_test');
          expect(audit.event.entityType).toBe('Job');
        }
      }
    }
  });
});
