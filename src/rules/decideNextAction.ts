// ═══════════════════════════════════════════════════════════════
// CONNECTOR 2036 — SYSTEM DECISION ENGINE
// The brain. Given context, decides what the system does next.
// User doesn't decide. System decides.
// ═══════════════════════════════════════════════════════════════

import {
  MatchState,
  MatchContext,
  Worker,
  Job,
  Employer,
  TrustTier,
  EscrowState,
  VerificationState,
  JobState,
} from '../domain/entities';
import { MatchEvent, TIMEOUTS } from '../domain/events';
import { getTierPrivileges } from './tiers';
import { shouldSuspend, getActivePenalties } from './penalties';
import {
  canTransitionToObserved,
  canTransitionToReserved,
  canTransitionToLocked,
} from '../domain/invariants';

// ─── System Action ────────────────────────────────────────────

export interface SystemAction {
  type: SystemActionType;
  matchId: string;
  event: MatchEvent;
  priority: number;      // lower = higher priority
  reason: string;
}

export type SystemActionType =
  | 'EVALUATE_CANDIDATE'
  | 'AUTO_RESERVE'
  | 'AUTO_LOCK'
  | 'CHECK_TIMEOUT'
  | 'REQUEST_FUNDING'
  | 'START_VERIFICATION'
  | 'RELEASE_PAYMENT'
  | 'ARCHIVE'
  | 'SUSPEND_USER'
  | 'ESCALATE';

// ─── What the User is Allowed to Do ──────────────────────────

export interface UserAction {
  type: UserActionType;
  label: string;
  consequence: string;    // always show what happens
  deadline: number | null;
}

export type UserActionType =
  | 'SEND_PRESENCE_PING'
  | 'DECLINE'
  | 'CONFIRM_COMPLETION'
  | 'OPEN_DISPUTE'
  | 'FUND_ESCROW'
  | 'NONE';

// ─── Decision Result ──────────────────────────────────────────

export interface DecisionResult {
  systemActions: SystemAction[];
  userAction: UserAction;
  nextDeadline: number | null;
  consequenceMessage: string | null;
}

// ─── Main Decision Function ──────────────────────────────────

export function decideNextAction(ctx: MatchContext): DecisionResult {
  const { match, worker, employer, escrow, verification, activePenalties, now } = ctx;

  // Check for suspension first
  if (shouldSuspend(activePenalties, now)) {
    return {
      systemActions: [{
        type: 'SUSPEND_USER',
        matchId: match.id,
        event: { type: 'SYSTEM_FORCE_FAIL', timestamp: now, reason: 'Penalty threshold exceeded' },
        priority: 0,
        reason: 'Accumulated penalties exceed threshold',
      }],
      userAction: { type: 'NONE', label: '', consequence: 'Account suspended due to penalty accumulation', deadline: null },
      nextDeadline: null,
      consequenceMessage: 'Account suspended. Contact support.',
    };
  }

  switch (match.state) {
    case MatchState.CANDIDATE:
      return decideCandidateActions(ctx);
    case MatchState.OBSERVED:
      return decideObservedActions(ctx);
    case MatchState.RESERVED:
      return decideReservedActions(ctx);
    case MatchState.LOCKED:
      return decideLockedActions(ctx);
    case MatchState.ACTIVE:
      return decideActiveActions(ctx);
    case MatchState.VERIFIED:
      return decideVerifiedActions(ctx);
    case MatchState.SETTLED:
      return decideSettledActions(ctx);
    default:
      return {
        systemActions: [],
        userAction: { type: 'NONE', label: '', consequence: '', deadline: null },
        nextDeadline: null,
        consequenceMessage: null,
      };
  }
}

// ─── State-specific Decision Functions ────────────────────────

function decideCandidateActions(ctx: MatchContext): DecisionResult {
  const systemActions: SystemAction[] = [];

  if (canTransitionToObserved(ctx)) {
    systemActions.push({
      type: 'EVALUATE_CANDIDATE',
      matchId: ctx.match.id,
      event: { type: 'SYSTEM_SCORE_PASS', timestamp: ctx.now },
      priority: 2,
      reason: 'Worker meets score threshold for observation',
    });
  }

  return {
    systemActions,
    userAction: { type: 'NONE', label: '', consequence: '', deadline: null },
    nextDeadline: null,
    consequenceMessage: null,
  };
}

function decideObservedActions(ctx: MatchContext): DecisionResult {
  const systemActions: SystemAction[] = [];

  if (canTransitionToReserved(ctx)) {
    systemActions.push({
      type: 'AUTO_RESERVE',
      matchId: ctx.match.id,
      event: { type: 'SYSTEM_AUTO_RESERVE', timestamp: ctx.now },
      priority: 1,
      reason: 'Worker tier qualifies for auto-reservation',
    });
  }

  return {
    systemActions,
    userAction: { type: 'NONE', label: '', consequence: '', deadline: null },
    nextDeadline: null,
    consequenceMessage: 'System is evaluating your fit.',
  };
}

function decideReservedActions(ctx: MatchContext): DecisionResult {
  const { match, now } = ctx;
  const systemActions: SystemAction[] = [];

  // Check timeout
  if (match.reservedUntil && now > match.reservedUntil) {
    systemActions.push({
      type: 'CHECK_TIMEOUT',
      matchId: match.id,
      event: { type: 'TIMEOUT_RESERVED', timestamp: now },
      priority: 0,
      reason: 'Reserve window expired',
    });
  }

  // Check if we can lock (presence confirmed)
  if (canTransitionToLocked(ctx)) {
    systemActions.push({
      type: 'AUTO_LOCK',
      matchId: match.id,
      event: { type: 'SYSTEM_LOCK_ON_SIGNAL', timestamp: now },
      priority: 1,
      reason: 'Presence confirmed, employer billing OK',
    });
  }

  const privileges = getTierPrivileges(ctx.worker.shadow.trustTier);
  const declineConsequence = privileges.freeDeclinesPerMonth > 0
    ? 'Decline will use 1 of your free declines this month.'
    : 'Decline will reduce availability window for next 7 offers.';

  return {
    systemActions,
    userAction: {
      type: 'SEND_PRESENCE_PING',
      label: 'Confirm presence',
      consequence: 'Silence will be treated as decline after deadline.',
      deadline: match.reservedUntil,
    },
    nextDeadline: match.reservedUntil,
    consequenceMessage: declineConsequence,
  };
}

function decideLockedActions(ctx: MatchContext): DecisionResult {
  const { match, escrow, now } = ctx;
  const systemActions: SystemAction[] = [];

  // Check lock timeout
  if (match.lockExpiresAt && now > match.lockExpiresAt) {
    systemActions.push({
      type: 'CHECK_TIMEOUT',
      matchId: match.id,
      event: { type: 'TIMEOUT_LOCKED', timestamp: now },
      priority: 0,
      reason: 'Lock window expired, escrow not funded',
    });
  }

  // Check if escrow is funded
  if (escrow && escrow.state === EscrowState.FUNDED) {
    systemActions.push({
      type: 'REQUEST_FUNDING',
      matchId: match.id,
      event: { type: 'ESCROW_FUNDED', timestamp: now },
      priority: 1,
      reason: 'Escrow funded, activate shift',
    });
  }

  return {
    systemActions,
    userAction: {
      type: 'FUND_ESCROW',
      label: 'Fund escrow',
      consequence: 'Failure to fund within deadline releases worker and applies penalty.',
      deadline: match.lockExpiresAt,
    },
    nextDeadline: match.lockExpiresAt,
    consequenceMessage: 'Worker locked. Fund escrow to start shift.',
  };
}

function decideActiveActions(ctx: MatchContext): DecisionResult {
  const { match, job, verification, now } = ctx;
  const systemActions: SystemAction[] = [];

  // Check if shift has ended (based on job.endAt)
  if (now >= job.endAt && (!verification || verification.state === VerificationState.NONE)) {
    systemActions.push({
      type: 'START_VERIFICATION',
      matchId: match.id,
      event: { type: 'VERIFICATION_CONFIRMED', timestamp: now }, // will be replaced by verification FSM
      priority: 1,
      reason: 'Shift ended, start verification process',
    });
  }

  return {
    systemActions,
    userAction: {
      type: 'OPEN_DISPUTE',
      label: 'Report issue',
      consequence: 'Opening a dispute will hold funds until resolution.',
      deadline: null,
    },
    nextDeadline: job.endAt,
    consequenceMessage: 'Shift in progress. Escrow secured.',
  };
}

function decideVerifiedActions(ctx: MatchContext): DecisionResult {
  const { match, escrow, now } = ctx;
  const systemActions: SystemAction[] = [];

  if (escrow && escrow.state === EscrowState.RELEASABLE) {
    systemActions.push({
      type: 'RELEASE_PAYMENT',
      matchId: match.id,
      event: { type: 'ESCROW_RELEASE', timestamp: now },
      priority: 0,
      reason: 'Verification confirmed, release funds',
    });
  }

  return {
    systemActions,
    userAction: { type: 'NONE', label: '', consequence: '', deadline: null },
    nextDeadline: null,
    consequenceMessage: 'Verification complete. Payment releasing.',
  };
}

function decideSettledActions(ctx: MatchContext): DecisionResult {
  const { match, now } = ctx;
  const systemActions: SystemAction[] = [];

  if (match.settledAt && now >= match.settledAt + TIMEOUTS.ARCHIVE_DELAY) {
    systemActions.push({
      type: 'ARCHIVE',
      matchId: match.id,
      event: { type: 'SYSTEM_ARCHIVE', timestamp: now },
      priority: 5,
      reason: '30 days since settlement, archive',
    });
  }

  return {
    systemActions,
    userAction: { type: 'NONE', label: '', consequence: '', deadline: null },
    nextDeadline: match.settledAt ? match.settledAt + TIMEOUTS.ARCHIVE_DELAY : null,
    consequenceMessage: 'Shift complete. Payment settled.',
  };
}

// ─── Batch Decision (for system tick) ─────────────────────────

export function decideNextActions(contexts: MatchContext[]): SystemAction[] {
  const allActions: SystemAction[] = [];

  for (const ctx of contexts) {
    const result = decideNextAction(ctx);
    allActions.push(...result.systemActions);
  }

  // Sort by priority (lower = execute first)
  return allActions.sort((a, b) => a.priority - b.priority);
}

// ─── What UI shows to user ────────────────────────────────────

export function getUserView(ctx: MatchContext): {
  state: MatchState;
  userAction: UserAction;
  deadline: number | null;
  consequence: string | null;
  escrowStatus: string | null;
} {
  const decision = decideNextAction(ctx);

  return {
    state: ctx.match.state,
    userAction: decision.userAction,
    deadline: decision.nextDeadline,
    consequence: decision.consequenceMessage,
    escrowStatus: ctx.escrow
      ? `${ctx.escrow.state}: ${ctx.escrow.amount} ${ctx.escrow.currency}`
      : null,
  };
}
