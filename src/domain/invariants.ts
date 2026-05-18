// ═══════════════════════════════════════════════════════════════
// CONNECTOR 2036 — DOMAIN INVARIANTS (GUARDS)
// Pure boolean functions. No side effects.
// These decide whether a transition is allowed.
// ═══════════════════════════════════════════════════════════════

import {
  Worker,
  Employer,
  Job,
  Match,
  Escrow,
  Verification,
  Penalty,
  ShadowProfile,
  TrustTier,
  JobState,
  EscrowState,
  VerificationState,
  MatchState,
  MatchContext,
} from './entities';

// ─── Score Thresholds ─────────────────────────────────────────

const THRESHOLDS = {
  MIN_RELIABILITY_FOR_OBSERVED: 60,
  MIN_RELIABILITY_FOR_RESERVE: 50,
  TRUST_TIERS_ALLOWED_RESERVE: [TrustTier.SILVER, TrustTier.GOLD, TrustTier.PLATINUM] as TrustTier[],
  MAX_ACTIVE_PENALTIES: 5,
  MAX_SILENCE_RATIO: 0.4,
} as const;

export { THRESHOLDS };

// ─── Worker Guards ────────────────────────────────────────────

export function workerMeetsScoreForObserved(shadow: ShadowProfile): boolean {
  return shadow.reliabilityScore >= THRESHOLDS.MIN_RELIABILITY_FOR_OBSERVED;
}

export function workerTierAllowsReserve(shadow: ShadowProfile): boolean {
  return THRESHOLDS.TRUST_TIERS_ALLOWED_RESERVE.includes(shadow.trustTier);
}

export function workerHasNoActiveConflicts(penalties: Penalty[], now: number): boolean {
  const active = penalties.filter(p => p.expiresAt > now);
  return active.length < THRESHOLDS.MAX_ACTIVE_PENALTIES;
}

export function workerSilenceRatioAcceptable(shadow: ShadowProfile): boolean {
  return shadow.silenceRatio < THRESHOLDS.MAX_SILENCE_RATIO;
}

export function workerIsIdle(worker: Worker): boolean {
  return worker.status === 'IDLE';
}

// ─── Job Guards ───────────────────────────────────────────────

export function jobIsOpen(job: Job): boolean {
  return job.state === JobState.OPEN;
}

export function jobIsNotExpired(job: Job, now: number): boolean {
  return job.startAt > now;
}

// ─── Employer Guards ──────────────────────────────────────────

export function employerBillingOK(employer: Employer): boolean {
  return employer.billingStatus === 'active';
}

export function employerNotBlocked(employer: Employer): boolean {
  return employer.billingStatus !== 'blocked';
}

// ─── Match Guards ─────────────────────────────────────────────

export function matchReserveNotExpired(match: Match, now: number): boolean {
  return match.reservedUntil !== null && now <= match.reservedUntil;
}

export function matchLockNotExpired(match: Match, now: number): boolean {
  return match.lockExpiresAt !== null && now <= match.lockExpiresAt;
}

export function matchIsInState(match: Match, state: MatchState): boolean {
  return match.state === state;
}

// ─── Escrow Guards ────────────────────────────────────────────

export function escrowIsFunded(escrow: Escrow | null): boolean {
  return escrow !== null && escrow.state === EscrowState.FUNDED;
}

export function escrowIsReleasable(escrow: Escrow | null): boolean {
  return escrow !== null && escrow.state === EscrowState.RELEASABLE;
}

export function escrowIsInHold(escrow: Escrow | null): boolean {
  return escrow !== null && escrow.state === EscrowState.HOLD;
}

// ─── Verification Guards ──────────────────────────────────────

export function verificationIsConfirmed(verification: Verification | null): boolean {
  return verification !== null && verification.state === VerificationState.CONFIRMED;
}

export function verificationNotTimedOut(verification: Verification | null, now: number): boolean {
  if (!verification || !verification.deadline) return false;
  return now <= verification.deadline;
}

// ─── Presence Guards ──────────────────────────────────────────

export function receivedPresencePing(signals: Array<{ type: string; receivedAt: number }>, since: number): boolean {
  return signals.some(s => s.type === 'presence_ping' && s.receivedAt >= since);
}

// ─── Composite Guards (used by FSM) ──────────────────────────

export function canTransitionToObserved(ctx: MatchContext): boolean {
  return (
    workerMeetsScoreForObserved(ctx.worker.shadow) &&
    jobIsOpen(ctx.job) &&
    jobIsNotExpired(ctx.job, ctx.now) &&
    workerIsIdle(ctx.worker)
  );
}

export function canTransitionToReserved(ctx: MatchContext): boolean {
  return (
    workerTierAllowsReserve(ctx.worker.shadow) &&
    workerHasNoActiveConflicts(ctx.activePenalties, ctx.now) &&
    workerSilenceRatioAcceptable(ctx.worker.shadow) &&
    jobIsOpen(ctx.job)
  );
}

export function canTransitionToLocked(ctx: MatchContext): boolean {
  return (
    matchReserveNotExpired(ctx.match, ctx.now) &&
    employerBillingOK(ctx.employer)
  );
}

export function canTransitionToActive(ctx: MatchContext): boolean {
  return (
    escrowIsFunded(ctx.escrow) &&
    matchLockNotExpired(ctx.match, ctx.now)
  );
}

export function canTransitionToVerified(ctx: MatchContext): boolean {
  return verificationIsConfirmed(ctx.verification);
}

export function canTransitionToSettled(ctx: MatchContext): boolean {
  return escrowIsReleasable(ctx.escrow);
}

export function canTransitionToArchived(ctx: MatchContext): boolean {
  if (!ctx.match.settledAt) return false;
  const thirtyDays = 30 * 24 * 60 * 60 * 1000;
  return ctx.now >= ctx.match.settledAt + thirtyDays;
}

export function reserveHasTimedOut(ctx: MatchContext): boolean {
  return (
    ctx.match.reservedUntil !== null &&
    ctx.now > ctx.match.reservedUntil
  );
}

export function lockHasTimedOut(ctx: MatchContext): boolean {
  return (
    ctx.match.lockExpiresAt !== null &&
    ctx.now > ctx.match.lockExpiresAt
  );
}
