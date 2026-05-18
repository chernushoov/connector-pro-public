// ═══════════════════════════════════════════════════════════════
// CONNECTOR 2036 — TRUST TIERS
// Higher tier = less UI, more freedom, faster payouts.
// Lower tier = more restrictions, longer holds, less choice.
// ═══════════════════════════════════════════════════════════════

import { ShadowProfile, TrustTier } from '../domain/entities';

// ─── Tier Thresholds ──────────────────────────────────────────

interface TierThreshold {
  tier: TrustTier;
  minReliability: number;
  minLatency: number;
  maxSilenceRatio: number;
  minConflictScore: number;
  minPaymentScore: number;
}

const TIER_THRESHOLDS: TierThreshold[] = [
  {
    tier: TrustTier.PLATINUM,
    minReliability: 90,
    minLatency: 85,
    maxSilenceRatio: 0.05,
    minConflictScore: 90,
    minPaymentScore: 90,
  },
  {
    tier: TrustTier.GOLD,
    minReliability: 75,
    minLatency: 70,
    maxSilenceRatio: 0.15,
    minConflictScore: 75,
    minPaymentScore: 75,
  },
  {
    tier: TrustTier.SILVER,
    minReliability: 60,
    minLatency: 55,
    maxSilenceRatio: 0.25,
    minConflictScore: 60,
    minPaymentScore: 60,
  },
  // BRONZE is the fallback — everyone starts here
];

// ─── Compute Tier ─────────────────────────────────────────────

export function computeTrustTier(profile: Omit<ShadowProfile, 'trustTier'>): TrustTier {
  for (const threshold of TIER_THRESHOLDS) {
    if (
      profile.reliabilityScore >= threshold.minReliability &&
      profile.latencyScore >= threshold.minLatency &&
      profile.silenceRatio <= threshold.maxSilenceRatio &&
      profile.conflictHistoryScore >= threshold.minConflictScore &&
      profile.paymentFrictionScore >= threshold.minPaymentScore
    ) {
      return threshold.tier;
    }
  }
  return TrustTier.BRONZE;
}

// ─── Tier Privileges ──────────────────────────────────────────

export interface TierPrivileges {
  /** How many confirmation steps in UI */
  confirmationSteps: number;
  /** Escrow hold duration multiplier (lower = faster payouts) */
  escrowHoldMultiplier: number;
  /** Can decline without penalty (N per period) */
  freeDeclinesPerMonth: number;
  /** Reservation window (ms) — higher tier = longer window */
  reserveWindowMs: number;
  /** Whether profile shows minimal or full UI */
  minimalUI: boolean;
  /** Priority in matching queue (lower = higher priority) */
  matchPriority: number;
  /** Auto-confirm verification (skip employer confirm step) */
  autoVerification: boolean;
}

const TIER_PRIVILEGES: Record<TrustTier, TierPrivileges> = {
  [TrustTier.PLATINUM]: {
    confirmationSteps: 0,
    escrowHoldMultiplier: 0.5,
    freeDeclinesPerMonth: 3,
    reserveWindowMs: 120 * 60 * 1000, // 2 hours
    minimalUI: true,
    matchPriority: 1,
    autoVerification: true,
  },
  [TrustTier.GOLD]: {
    confirmationSteps: 1,
    escrowHoldMultiplier: 0.75,
    freeDeclinesPerMonth: 2,
    reserveWindowMs: 90 * 60 * 1000, // 90 min
    minimalUI: true,
    matchPriority: 2,
    autoVerification: false,
  },
  [TrustTier.SILVER]: {
    confirmationSteps: 2,
    escrowHoldMultiplier: 1.0,
    freeDeclinesPerMonth: 1,
    reserveWindowMs: 60 * 60 * 1000, // 60 min
    minimalUI: false,
    matchPriority: 3,
    autoVerification: false,
  },
  [TrustTier.BRONZE]: {
    confirmationSteps: 3,
    escrowHoldMultiplier: 1.5,
    freeDeclinesPerMonth: 0,
    reserveWindowMs: 45 * 60 * 1000, // 45 min
    minimalUI: false,
    matchPriority: 4,
    autoVerification: false,
  },
};

export function getTierPrivileges(tier: TrustTier): TierPrivileges {
  return TIER_PRIVILEGES[tier];
}

// ─── Tier Impact on Penalties ─────────────────────────────────

export interface TierPenaltyModifier {
  /** Weight multiplier for penalties (higher tier = softer punishments) */
  penaltyWeightMultiplier: number;
  /** TTL multiplier (higher tier = shorter penalty duration) */
  penaltyTtlMultiplier: number;
}

const TIER_PENALTY_MODIFIERS: Record<TrustTier, TierPenaltyModifier> = {
  [TrustTier.PLATINUM]: { penaltyWeightMultiplier: 0.5, penaltyTtlMultiplier: 0.5 },
  [TrustTier.GOLD]: { penaltyWeightMultiplier: 0.75, penaltyTtlMultiplier: 0.75 },
  [TrustTier.SILVER]: { penaltyWeightMultiplier: 1.0, penaltyTtlMultiplier: 1.0 },
  [TrustTier.BRONZE]: { penaltyWeightMultiplier: 1.5, penaltyTtlMultiplier: 1.5 },
};

export function getTierPenaltyModifier(tier: TrustTier): TierPenaltyModifier {
  return TIER_PENALTY_MODIFIERS[tier];
}

// ─── What the user sees based on tier ─────────────────────────

export interface TierUIVisibility {
  /** Show countdown timers */
  showTimers: boolean;
  /** Show consequence warnings before actions */
  showConsequences: boolean;
  /** Show full audit trail */
  showFullAudit: boolean;
  /** Number of past events visible */
  auditHistoryDepth: number;
  /** Show penalty details */
  showPenaltyDetails: boolean;
}

export function getTierUIVisibility(tier: TrustTier): TierUIVisibility {
  switch (tier) {
    case TrustTier.PLATINUM:
      return {
        showTimers: false,       // trusts the user
        showConsequences: false, // no need to warn
        showFullAudit: true,
        auditHistoryDepth: 100,
        showPenaltyDetails: false,
      };
    case TrustTier.GOLD:
      return {
        showTimers: true,
        showConsequences: false,
        showFullAudit: true,
        auditHistoryDepth: 50,
        showPenaltyDetails: false,
      };
    case TrustTier.SILVER:
      return {
        showTimers: true,
        showConsequences: true,
        showFullAudit: true,
        auditHistoryDepth: 30,
        showPenaltyDetails: true,
      };
    case TrustTier.BRONZE:
      return {
        showTimers: true,
        showConsequences: true,  // maximum pressure
        showFullAudit: false,    // limited visibility
        auditHistoryDepth: 10,
        showPenaltyDetails: true,
      };
  }
}
