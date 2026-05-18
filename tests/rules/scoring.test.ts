// ═══════════════════════════════════════════════════════════════
// CONNECTOR 2036 — SCORING & TIER TESTS
// Shadow Profile is invisible. But it decides everything.
// ═══════════════════════════════════════════════════════════════

import { describe, it, expect } from 'vitest';
import {
  computeReliabilityScore,
  computeLatencyScore,
  computeSilenceRatio,
  computeConflictScore,
  computePaymentFrictionScore,
  computeShadowProfile,
} from '../../src/rules/scoring';
import { computeTrustTier, getTierPrivileges } from '../../src/rules/tiers';
import {
  createPenalty,
  getActivePenalties,
  shouldSuspend,
  calculateFinancialPenalty,
  getPenaltyStackMultiplier,
} from '../../src/rules/penalties';
import { AuditEvent, Penalty, TrustTier, PenaltyType, ActorType } from '../../src/domain/entities';

// ─── Helpers ──────────────────────────────────────────────────

function createAuditEvent(eventType: string, timestamp: number = Date.now(), overrides: Partial<AuditEvent> = {}): AuditEvent {
  return {
    id: `audit_${Math.random().toString(36).slice(2)}`,
    timestamp,
    actor: ActorType.SYSTEM,
    entityType: 'Match',
    entityId: 'match_1',
    eventType,
    payload: {},
    ...overrides,
  };
}

function createTestPenalty(type: PenaltyType, weight: number, daysUntilExpiry: number = 7): Penalty {
  const now = Date.now();
  return {
    id: `penalty_${Math.random().toString(36).slice(2)}`,
    subjectType: 'Worker',
    subjectId: 'worker_1',
    type,
    weight,
    reason: 'Test penalty',
    createdAt: now,
    expiresAt: now + daysUntilExpiry * 24 * 60 * 60 * 1000,
    appliedToMatchId: null,
  };
}

// ─── Reliability Score Tests ──────────────────────────────────

describe('Reliability Score', () => {
  it('starts at 70 with no events', () => {
    const score = computeReliabilityScore([], []);
    expect(score).toBe(70);
  });

  it('increases on SETTLED events', () => {
    const events = [
      createAuditEvent('SETTLED'),
      createAuditEvent('SETTLED'),
    ];
    const score = computeReliabilityScore(events, []);
    expect(score).toBe(80); // 70 + 5 + 5
  });

  it('decreases on RESERVE_TIMEOUT', () => {
    const events = [createAuditEvent('RESERVE_TIMEOUT')];
    const score = computeReliabilityScore(events, []);
    expect(score).toBe(62); // 70 - 8
  });

  it('heavily penalizes NO_SHOW', () => {
    const events = [createAuditEvent('NO_SHOW')];
    const score = computeReliabilityScore(events, []);
    expect(score).toBe(55); // 70 - 15
  });

  it('active penalties further reduce score', () => {
    const penalties = [createTestPenalty(PenaltyType.SILENCE_AUTO_DECLINE, 10)];
    const score = computeReliabilityScore([], penalties);
    expect(score).toBe(65); // 70 - (10 * 0.5)
  });

  it('clamps to 0..100', () => {
    const events = Array(20).fill(null).map(() => createAuditEvent('NO_SHOW'));
    const score = computeReliabilityScore(events, []);
    expect(score).toBe(0); // clamped
  });
});

// ─── Silence Ratio Tests ──────────────────────────────────────

describe('Silence Ratio', () => {
  it('returns 0 with no reservations', () => {
    const ratio = computeSilenceRatio([]);
    expect(ratio).toBe(0);
  });

  it('returns 0 when no timeouts', () => {
    const events = [
      createAuditEvent('AUTO_RESERVED'),
      createAuditEvent('AUTO_RESERVED'),
    ];
    const ratio = computeSilenceRatio(events);
    expect(ratio).toBe(0);
  });

  it('calculates correct ratio', () => {
    const events = [
      createAuditEvent('AUTO_RESERVED'),
      createAuditEvent('AUTO_RESERVED'),
      createAuditEvent('AUTO_RESERVED'),
      createAuditEvent('AUTO_RESERVED'),
      createAuditEvent('RESERVE_TIMEOUT'),
      createAuditEvent('RESERVE_TIMEOUT'),
    ];
    const ratio = computeSilenceRatio(events);
    expect(ratio).toBe(0.5); // 2 timeouts / 4 reservations
  });
});

// ─── Conflict Score Tests ─────────────────────────────────────

describe('Conflict Score', () => {
  it('starts at 100 (clean)', () => {
    const score = computeConflictScore([], []);
    expect(score).toBe(100);
  });

  it('decreases with disputes', () => {
    const events = [
      createAuditEvent('DISPUTE_OPENED'),
      createAuditEvent('DISPUTE_OPENED'),
    ];
    const score = computeConflictScore(events, []);
    expect(score).toBe(90); // 100 - 5 - 5
  });

  it('heavily penalizes lost disputes', () => {
    const events = [createAuditEvent('DISPUTE_RESOLVED_REFUND')];
    const score = computeConflictScore(events, []);
    expect(score).toBe(90); // 100 - 10
  });
});

// ─── Trust Tier Computation ───────────────────────────────────

describe('Trust Tiers', () => {
  it('assigns PLATINUM for excellent scores', () => {
    const tier = computeTrustTier({
      reliabilityScore: 95,
      latencyScore: 90,
      silenceRatio: 0.02,
      conflictHistoryScore: 95,
      paymentFrictionScore: 92,
    });
    expect(tier).toBe(TrustTier.PLATINUM);
  });

  it('assigns GOLD for good scores', () => {
    const tier = computeTrustTier({
      reliabilityScore: 80,
      latencyScore: 75,
      silenceRatio: 0.10,
      conflictHistoryScore: 80,
      paymentFrictionScore: 80,
    });
    expect(tier).toBe(TrustTier.GOLD);
  });

  it('assigns SILVER for moderate scores', () => {
    const tier = computeTrustTier({
      reliabilityScore: 65,
      latencyScore: 60,
      silenceRatio: 0.20,
      conflictHistoryScore: 65,
      paymentFrictionScore: 65,
    });
    expect(tier).toBe(TrustTier.SILVER);
  });

  it('assigns BRONZE for low scores', () => {
    const tier = computeTrustTier({
      reliabilityScore: 50,
      latencyScore: 40,
      silenceRatio: 0.35,
      conflictHistoryScore: 50,
      paymentFrictionScore: 50,
    });
    expect(tier).toBe(TrustTier.BRONZE);
  });

  it('single weak metric prevents higher tier', () => {
    const tier = computeTrustTier({
      reliabilityScore: 95,
      latencyScore: 90,
      silenceRatio: 0.30, // too high for PLATINUM/GOLD
      conflictHistoryScore: 95,
      paymentFrictionScore: 92,
    });
    expect(tier).not.toBe(TrustTier.PLATINUM);
    expect(tier).not.toBe(TrustTier.GOLD);
  });
});

// ─── Tier Privileges ──────────────────────────────────────────

describe('Tier Privileges', () => {
  it('PLATINUM gets minimal UI', () => {
    const priv = getTierPrivileges(TrustTier.PLATINUM);
    expect(priv.minimalUI).toBe(true);
    expect(priv.confirmationSteps).toBe(0);
    expect(priv.autoVerification).toBe(true);
  });

  it('BRONZE gets maximum restrictions', () => {
    const priv = getTierPrivileges(TrustTier.BRONZE);
    expect(priv.minimalUI).toBe(false);
    expect(priv.confirmationSteps).toBe(3);
    expect(priv.freeDeclinesPerMonth).toBe(0);
    expect(priv.escrowHoldMultiplier).toBe(1.5);
  });

  it('higher tier = faster payouts', () => {
    const platinum = getTierPrivileges(TrustTier.PLATINUM);
    const bronze = getTierPrivileges(TrustTier.BRONZE);
    expect(platinum.escrowHoldMultiplier).toBeLessThan(bronze.escrowHoldMultiplier);
  });
});

// ─── Penalty Creation ─────────────────────────────────────────

describe('Penalties', () => {
  it('creates penalty with tier-adjusted weight', () => {
    const penalty = createPenalty(
      'p1', 'Worker', 'worker_1',
      PenaltyType.SILENCE_AUTO_DECLINE,
      TrustTier.PLATINUM,
      Date.now(),
    );
    // PLATINUM modifier = 0.5
    expect(penalty.weight).toBe(5); // 10 * 0.5
  });

  it('BRONZE gets heavier penalties', () => {
    const penalty = createPenalty(
      'p1', 'Worker', 'worker_1',
      PenaltyType.SILENCE_AUTO_DECLINE,
      TrustTier.BRONZE,
      Date.now(),
    );
    // BRONZE modifier = 1.5
    expect(penalty.weight).toBe(15); // 10 * 1.5
  });

  it('filters active penalties correctly', () => {
    const now = Date.now();
    const penalties: Penalty[] = [
      { ...createTestPenalty(PenaltyType.SILENCE_AUTO_DECLINE, 10, 7) },
      { ...createTestPenalty(PenaltyType.MANUAL_CANCEL, 15, -1) }, // expired
    ];
    penalties[1].expiresAt = now - 1000; // ensure expired

    const active = getActivePenalties(penalties, now);
    expect(active.length).toBe(1);
  });

  it('triggers suspension at threshold', () => {
    const now = Date.now();
    const penalties = Array(10).fill(null).map(() =>
      createTestPenalty(PenaltyType.SILENCE_AUTO_DECLINE, 10, 7),
    );
    // total weight = 100, threshold = 80
    expect(shouldSuspend(penalties, now)).toBe(true);
  });

  it('does not suspend below threshold', () => {
    const now = Date.now();
    const penalties = [createTestPenalty(PenaltyType.SILENCE_AUTO_DECLINE, 10, 7)];
    expect(shouldSuspend(penalties, now)).toBe(false);
  });

  it('calculates financial penalty for MANUAL_CANCEL', () => {
    const result = calculateFinancialPenalty(PenaltyType.MANUAL_CANCEL, 500, TrustTier.BRONZE);
    expect(result).not.toBeNull();
    expect(result!.amount).toBe(100); // 500 * 0.20
  });

  it('stacks repeated penalties', () => {
    const now = Date.now();
    const existing = [
      createTestPenalty(PenaltyType.SILENCE_AUTO_DECLINE, 10, 7),
      createTestPenalty(PenaltyType.SILENCE_AUTO_DECLINE, 10, 7),
    ];
    const multiplier = getPenaltyStackMultiplier(existing, now, PenaltyType.SILENCE_AUTO_DECLINE);
    expect(multiplier).toBe(2.0); // 1 + (2 * 0.5)
  });
});

// ─── Full Shadow Profile ──────────────────────────────────────

describe('Shadow Profile Computation', () => {
  it('computes full profile from events', () => {
    const now = Date.now();
    const events: AuditEvent[] = [
      createAuditEvent('AUTO_RESERVED', now - 100000),
      createAuditEvent('SETTLED', now - 50000),
      createAuditEvent('SETTLED', now - 40000),
    ];

    const profile = computeShadowProfile(events, [], now);

    expect(profile.reliabilityScore).toBeGreaterThan(70);
    expect(profile.silenceRatio).toBe(0);
    expect(profile.trustTier).toBeDefined();
  });

  it('bad history produces low tier', () => {
    const now = Date.now();
    const events: AuditEvent[] = [
      createAuditEvent('AUTO_RESERVED'),
      createAuditEvent('AUTO_RESERVED'),
      createAuditEvent('RESERVE_TIMEOUT'),
      createAuditEvent('RESERVE_TIMEOUT'),
      createAuditEvent('DISPUTE_OPENED'),
      createAuditEvent('NO_SHOW'),
    ];

    const penalties = [
      createTestPenalty(PenaltyType.SILENCE_AUTO_DECLINE, 10, 7),
      createTestPenalty(PenaltyType.NO_SHOW, 30, 30),
    ];

    const profile = computeShadowProfile(events, penalties, now);

    expect(profile.reliabilityScore).toBeLessThan(50);
    expect(profile.silenceRatio).toBe(1.0); // 2/2
    expect(profile.trustTier).toBe(TrustTier.BRONZE);
  });
});
