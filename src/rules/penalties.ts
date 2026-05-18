// ═══════════════════════════════════════════════════════════════
// CONNECTOR 2036 — PENALTY ENGINE
// Every action has financial weight, time penalty, reputation shadow.
// No free decisions.
// ═══════════════════════════════════════════════════════════════

import { Penalty, PenaltyType, TrustTier, ShadowProfile } from '../domain/entities';
import { getTierPenaltyModifier } from './tiers';

// ─── Penalty Definitions ──────────────────────────────────────

interface PenaltyDefinition {
  type: PenaltyType;
  baseWeight: number;
  baseTtlMs: number;
  description: string;
  effects: PenaltyEffect[];
}

interface PenaltyEffect {
  metric: keyof Omit<ShadowProfile, 'trustTier'>;
  impact: number; // negative = decrease
}

const PENALTY_DEFINITIONS: Record<PenaltyType, PenaltyDefinition> = {
  [PenaltyType.SILENCE_AUTO_DECLINE]: {
    type: PenaltyType.SILENCE_AUTO_DECLINE,
    baseWeight: 10,
    baseTtlMs: 7 * 24 * 60 * 60 * 1000,
    description: 'Silence interpreted as decline. Availability window reduced.',
    effects: [
      { metric: 'reliabilityScore', impact: -8 },
      { metric: 'silenceRatio', impact: 0.1 },
    ],
  },
  [PenaltyType.MANUAL_CANCEL]: {
    type: PenaltyType.MANUAL_CANCEL,
    baseWeight: 15,
    baseTtlMs: 14 * 24 * 60 * 60 * 1000,
    description: 'Manual cancellation. Financial fee applied. Trust tier impacted.',
    effects: [
      { metric: 'reliabilityScore', impact: -5 },
      { metric: 'conflictHistoryScore', impact: -3 },
    ],
  },
  [PenaltyType.LATE_RESPONSE]: {
    type: PenaltyType.LATE_RESPONSE,
    baseWeight: 5,
    baseTtlMs: 7 * 24 * 60 * 60 * 1000,
    description: 'Late response. Rating decay applied.',
    effects: [
      { metric: 'latencyScore', impact: -5 },
    ],
  },
  [PenaltyType.NO_SHOW]: {
    type: PenaltyType.NO_SHOW,
    baseWeight: 30,
    baseTtlMs: 30 * 24 * 60 * 60 * 1000,
    description: 'No show after lock. Severe penalty. Possible suspension.',
    effects: [
      { metric: 'reliabilityScore', impact: -15 },
      { metric: 'conflictHistoryScore', impact: -10 },
    ],
  },
  [PenaltyType.EMPLOYER_UNFUNDED_LOCK]: {
    type: PenaltyType.EMPLOYER_UNFUNDED_LOCK,
    baseWeight: 20,
    baseTtlMs: 14 * 24 * 60 * 60 * 1000,
    description: 'Failed to fund escrow. Temporarily blocked from locking.',
    effects: [
      { metric: 'paymentFrictionScore', impact: -10 },
      { metric: 'reliabilityScore', impact: -5 },
    ],
  },
  [PenaltyType.VERIFICATION_FAILED]: {
    type: PenaltyType.VERIFICATION_FAILED,
    baseWeight: 15,
    baseTtlMs: 14 * 24 * 60 * 60 * 1000,
    description: 'Verification failed. Funds held pending review.',
    effects: [
      { metric: 'reliabilityScore', impact: -8 },
      { metric: 'conflictHistoryScore', impact: -5 },
    ],
  },
  [PenaltyType.DISPUTE_LOST]: {
    type: PenaltyType.DISPUTE_LOST,
    baseWeight: 25,
    baseTtlMs: 30 * 24 * 60 * 60 * 1000,
    description: 'Dispute lost. Severe trust impact.',
    effects: [
      { metric: 'reliabilityScore', impact: -12 },
      { metric: 'conflictHistoryScore', impact: -15 },
    ],
  },
};

// ─── Create Penalty ───────────────────────────────────────────

export function createPenalty(
  id: string,
  subjectType: 'Worker' | 'Employer',
  subjectId: string,
  type: PenaltyType,
  tier: TrustTier,
  now: number,
  matchId: string | null = null,
): Penalty {
  const def = PENALTY_DEFINITIONS[type];
  const modifier = getTierPenaltyModifier(tier);

  const adjustedWeight = Math.round(def.baseWeight * modifier.penaltyWeightMultiplier);
  const adjustedTtl = Math.round(def.baseTtlMs * modifier.penaltyTtlMultiplier);

  return {
    id,
    subjectType,
    subjectId,
    type,
    weight: adjustedWeight,
    reason: def.description,
    createdAt: now,
    expiresAt: now + adjustedTtl,
    appliedToMatchId: matchId,
  };
}

// ─── Get Active Penalties ─────────────────────────────────────

export function getActivePenalties(penalties: Penalty[], now: number): Penalty[] {
  return penalties.filter(p => p.expiresAt > now);
}

// ─── Compute Penalty Impact ───────────────────────────────────

export function computePenaltyImpact(
  type: PenaltyType,
): PenaltyEffect[] {
  return PENALTY_DEFINITIONS[type].effects;
}

// ─── Total Penalty Weight ─────────────────────────────────────

export function totalActivePenaltyWeight(penalties: Penalty[], now: number): number {
  return getActivePenalties(penalties, now).reduce((sum, p) => sum + p.weight, 0);
}

// ─── Should Suspend ───────────────────────────────────────────

const SUSPENSION_THRESHOLD = 80;

export function shouldSuspend(penalties: Penalty[], now: number): boolean {
  return totalActivePenaltyWeight(penalties, now) >= SUSPENSION_THRESHOLD;
}

// ─── Financial Penalty Calculation ────────────────────────────

export interface FinancialPenalty {
  amount: number;
  currency: string;
  reason: string;
}

export function calculateFinancialPenalty(
  type: PenaltyType,
  baseJobRate: number,
  tier: TrustTier,
): FinancialPenalty | null {
  switch (type) {
    case PenaltyType.MANUAL_CANCEL:
      // Bronze pays 20% of job rate, Platinum pays 5%
      const cancelRates: Record<TrustTier, number> = {
        [TrustTier.BRONZE]: 0.20,
        [TrustTier.SILVER]: 0.15,
        [TrustTier.GOLD]: 0.10,
        [TrustTier.PLATINUM]: 0.05,
      };
      return {
        amount: baseJobRate * cancelRates[tier],
        currency: 'ILS',
        reason: 'Cancellation fee',
      };

    case PenaltyType.NO_SHOW:
      // No-show always costs 30% regardless of tier
      return {
        amount: baseJobRate * 0.30,
        currency: 'ILS',
        reason: 'No-show penalty',
      };

    default:
      return null; // No financial penalty for other types
  }
}

// ─── Penalty Stacking ─────────────────────────────────────────

export function getPenaltyStackMultiplier(
  existingPenalties: Penalty[],
  now: number,
  newType: PenaltyType,
): number {
  const active = getActivePenalties(existingPenalties, now);
  const sameType = active.filter(p => p.type === newType);

  // Each repeat of the same penalty type increases weight by 50%
  return 1 + (sameType.length * 0.5);
}

// ─── Get Penalty Definition ───────────────────────────────────

export function getPenaltyDefinition(type: PenaltyType): PenaltyDefinition {
  return PENALTY_DEFINITIONS[type];
}
