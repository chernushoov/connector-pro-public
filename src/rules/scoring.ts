// ═══════════════════════════════════════════════════════════════
// CONNECTOR 2036 — SCORING ENGINE
// Computes ShadowProfile from AuditEvent stream.
// Shadow Profile is never shown. It controls everything.
// ═══════════════════════════════════════════════════════════════

import { AuditEvent, ShadowProfile, Penalty } from '../domain/entities';
import { computeTrustTier } from './tiers';

// ─── Score Weights ────────────────────────────────────────────

const WEIGHTS = {
  // Reliability: how often you complete vs fail
  COMPLETED_MATCH: +3,
  SETTLED_MATCH: +5,
  SILENCE_TIMEOUT: -8,
  MANUAL_DECLINE: -5,
  NO_SHOW: -15,
  DISPUTE_LOST: -12,

  // Latency: how fast you respond
  FAST_PRESENCE_PING: +2,   // within 10 min
  NORMAL_PRESENCE_PING: +1, // within 30 min
  SLOW_PRESENCE_PING: -1,   // within 60 min
  LATE_RESPONSE: -3,

  // Payment friction (employer)
  FUNDED_ON_TIME: +3,
  UNFUNDED_LOCK: -10,
  DISPUTE_FILED: -5,

  // Conflict
  DISPUTE_OPENED: -3,
  PENALTY_APPLIED: -2,
} as const;

// ─── Compute Reliability Score ────────────────────────────────

export function computeReliabilityScore(
  events: AuditEvent[],
  activePenalties: Penalty[],
): number {
  let score = 70; // start at neutral-good

  for (const event of events) {
    switch (event.eventType) {
      case 'SETTLED':
        score += WEIGHTS.SETTLED_MATCH;
        break;
      case 'VERIFIED':
      case 'ACTIVATED':
        score += WEIGHTS.COMPLETED_MATCH;
        break;
      case 'RESERVE_TIMEOUT':
        score += WEIGHTS.SILENCE_TIMEOUT;
        break;
      case 'MANUAL_DECLINE':
        score += WEIGHTS.MANUAL_DECLINE;
        break;
      case 'NO_SHOW':
        score += WEIGHTS.NO_SHOW;
        break;
      case 'DISPUTE_RESOLVED_REFUND':
        score += WEIGHTS.DISPUTE_LOST;
        break;
    }
  }

  // Active penalties further reduce
  const penaltyReduction = activePenalties.reduce((sum, p) => sum + p.weight * 0.5, 0);
  score -= penaltyReduction;

  return clamp(score, 0, 100);
}

// ─── Compute Latency Score ────────────────────────────────────

export function computeLatencyScore(events: AuditEvent[]): number {
  let score = 70;

  const presencePings = events.filter(e => e.eventType === 'PRESENCE_PING');
  const reservations = events.filter(e => e.eventType === 'AUTO_RESERVED');

  for (const ping of presencePings) {
    // Find the corresponding reservation
    const reservation = reservations.find(
      r => r.entityId === ping.entityId && r.timestamp < ping.timestamp,
    );
    if (!reservation) continue;

    const responseTime = ping.timestamp - reservation.timestamp;
    if (responseTime < 10 * 60 * 1000) {
      score += WEIGHTS.FAST_PRESENCE_PING;
    } else if (responseTime < 30 * 60 * 1000) {
      score += WEIGHTS.NORMAL_PRESENCE_PING;
    } else {
      score += WEIGHTS.SLOW_PRESENCE_PING;
    }
  }

  const lateResponses = events.filter(e => e.eventType === 'LATE_RESPONSE');
  score += lateResponses.length * WEIGHTS.LATE_RESPONSE;

  return clamp(score, 0, 100);
}

// ─── Compute Silence Ratio ────────────────────────────────────

export function computeSilenceRatio(events: AuditEvent[]): number {
  const reservations = events.filter(e => e.eventType === 'AUTO_RESERVED');
  const timeouts = events.filter(e => e.eventType === 'RESERVE_TIMEOUT');

  if (reservations.length === 0) return 0;

  return timeouts.length / reservations.length;
}

// ─── Compute Conflict History ─────────────────────────────────

export function computeConflictScore(events: AuditEvent[], activePenalties: Penalty[]): number {
  let score = 100; // start at "clean"

  const disputes = events.filter(e =>
    e.eventType === 'DISPUTE_OPENED' ||
    e.eventType === 'DISPUTED',
  );
  score -= disputes.length * 5;

  const lostDisputes = events.filter(e =>
    e.eventType === 'DISPUTE_RESOLVED_REFUND' ||
    e.eventType === 'EMPLOYER_REJECTED',
  );
  score -= lostDisputes.length * 10;

  // Active penalties impact
  score -= activePenalties.length * 3;

  return clamp(score, 0, 100);
}

// ─── Compute Payment Friction (Employer) ──────────────────────

export function computePaymentFrictionScore(events: AuditEvent[]): number {
  let score = 80;

  const funded = events.filter(e => e.eventType === 'FUNDED');
  score += funded.length * WEIGHTS.FUNDED_ON_TIME;

  const unfunded = events.filter(e => e.eventType === 'LOCK_TIMEOUT');
  score += unfunded.length * WEIGHTS.UNFUNDED_LOCK;

  const disputes = events.filter(e => e.eventType === 'DISPUTED');
  score += disputes.length * WEIGHTS.DISPUTE_FILED;

  return clamp(score, 0, 100);
}

// ─── Full Shadow Profile Computation ──────────────────────────

export function computeShadowProfile(
  events: AuditEvent[],
  activePenalties: Penalty[],
  now: number,
): ShadowProfile {
  // Filter to only active penalties
  const currentPenalties = activePenalties.filter(p => p.expiresAt > now);

  const reliabilityScore = computeReliabilityScore(events, currentPenalties);
  const latencyScore = computeLatencyScore(events);
  const silenceRatio = computeSilenceRatio(events);
  const conflictHistoryScore = computeConflictScore(events, currentPenalties);
  const paymentFrictionScore = computePaymentFrictionScore(events);

  const trustTier = computeTrustTier({
    reliabilityScore,
    latencyScore,
    silenceRatio,
    conflictHistoryScore,
    paymentFrictionScore,
  });

  return {
    reliabilityScore,
    latencyScore,
    silenceRatio,
    conflictHistoryScore,
    paymentFrictionScore,
    trustTier,
  };
}

// ─── Utility ──────────────────────────────────────────────────

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}
