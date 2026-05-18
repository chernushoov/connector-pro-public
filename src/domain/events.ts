// ═══════════════════════════════════════════════════════════════
// CONNECTOR 2036 — DOMAIN EVENTS
// All state transitions are triggered by typed events.
// 90% of events are system-initiated. User actions are rare.
// ═══════════════════════════════════════════════════════════════

// ─── Match Events ─────────────────────────────────────────────

export type MatchEvent =
  | { type: 'SYSTEM_SCORE_PASS'; timestamp: number }
  | { type: 'SYSTEM_AUTO_RESERVE'; timestamp: number }
  | { type: 'WORKER_PRESENCE_PING'; timestamp: number }
  | { type: 'SYSTEM_LOCK_ON_SIGNAL'; timestamp: number }
  | { type: 'ESCROW_FUNDED'; timestamp: number }
  | { type: 'VERIFICATION_CONFIRMED'; timestamp: number }
  | { type: 'ESCROW_RELEASE'; timestamp: number }
  | { type: 'SYSTEM_ARCHIVE'; timestamp: number }
  // Failure events
  | { type: 'TIMEOUT_RESERVED'; timestamp: number }
  | { type: 'TIMEOUT_LOCKED'; timestamp: number }
  | { type: 'WORKER_MANUAL_DECLINE'; timestamp: number }
  | { type: 'EMPLOYER_CANCEL'; timestamp: number }
  | { type: 'SYSTEM_FORCE_FAIL'; timestamp: number; reason: string }
  | { type: 'VERIFICATION_REJECTED'; timestamp: number }
  | { type: 'DISPUTE_OPENED'; timestamp: number; openedBy: 'Worker' | 'Employer' }
  | { type: 'DISPUTE_RESOLVED_RELEASE'; timestamp: number }
  | { type: 'DISPUTE_RESOLVED_REFUND'; timestamp: number };

// ─── Job Events ───────────────────────────────────────────────

export type JobEvent =
  | { type: 'EMPLOYER_PUBLISH'; timestamp: number }
  | { type: 'SYSTEM_START_RESERVING'; timestamp: number }
  | { type: 'MATCH_LOCKED'; timestamp: number }
  | { type: 'SHIFT_STARTED'; timestamp: number }
  | { type: 'SHIFT_ENDED'; timestamp: number }
  | { type: 'VERIFICATION_COMPLETE'; timestamp: number }
  | { type: 'PAYMENT_RELEASED'; timestamp: number }
  | { type: 'SYSTEM_CLOSE'; timestamp: number }
  | { type: 'EMPLOYER_CANCEL'; timestamp: number };

// ─── Escrow Events ────────────────────────────────────────────

export type EscrowEvent =
  | { type: 'EMPLOYER_FUND'; timestamp: number; amount: number }
  | { type: 'SYSTEM_HOLD'; timestamp: number; reason: string }
  | { type: 'VERIFICATION_PASSED'; timestamp: number }
  | { type: 'SYSTEM_RELEASE'; timestamp: number }
  | { type: 'DISPUTE_FILED'; timestamp: number; filedBy: 'Worker' | 'Employer' }
  | { type: 'DISPUTE_RESOLVED_RELEASE'; timestamp: number }
  | { type: 'DISPUTE_RESOLVED_REFUND'; timestamp: number }
  | { type: 'SYSTEM_REFUND'; timestamp: number; reason: string };

// ─── Verification Events ──────────────────────────────────────

export type VerificationEvent =
  | { type: 'SHIFT_ENDED_START_VERIFICATION'; timestamp: number }
  | { type: 'SIGNAL_RECEIVED'; timestamp: number; signalType: string; value: unknown }
  | { type: 'EMPLOYER_CONFIRM'; timestamp: number }
  | { type: 'EMPLOYER_REJECT'; timestamp: number; reason: string }
  | { type: 'SYSTEM_AUTO_CONFIRM'; timestamp: number }
  | { type: 'TIMEOUT_VERIFICATION'; timestamp: number };

// ─── Timeout Definitions ──────────────────────────────────────

export const TIMEOUTS = {
  RESERVE_WINDOW: 90 * 60 * 1000,      // 90 minutes
  LOCK_WINDOW: 30 * 60 * 1000,         // 30 minutes
  VERIFICATION_WINDOW: 24 * 60 * 60 * 1000, // 24 hours
  ARCHIVE_DELAY: 30 * 24 * 60 * 60 * 1000,  // 30 days
  PRESENCE_PING_INTERVAL: 5 * 60 * 1000,    // 5 minutes
} as const;

// ─── Side Effect Types ────────────────────────────────────────

export type SideEffect =
  | { type: 'NOTIFY_WORKER'; workerId: string; message: string; tone: 'ORDER' | 'WARNING' | 'CONSEQUENCE' | 'CONFIRM' }
  | { type: 'NOTIFY_EMPLOYER'; employerId: string; message: string; tone: 'ORDER' | 'WARNING' | 'CONSEQUENCE' | 'CONFIRM' }
  | { type: 'APPLY_PENALTY'; subjectType: 'Worker' | 'Employer'; subjectId: string; penaltyType: string; weight: number; ttlMs: number }
  | { type: 'SET_TIMER'; timerId: string; matchId: string; durationMs: number; eventOnExpiry: MatchEvent }
  | { type: 'CANCEL_TIMER'; timerId: string }
  | { type: 'UPDATE_MATCH'; matchId: string; updates: Record<string, unknown> }
  | { type: 'UPDATE_JOB'; jobId: string; updates: Record<string, unknown> }
  | { type: 'UPDATE_ESCROW'; escrowId: string; updates: Record<string, unknown> }
  | { type: 'UPDATE_WORKER'; workerId: string; updates: Record<string, unknown> }
  | { type: 'RELEASE_FUNDS'; escrowId: string; toWorkerId: string; amount: number }
  | { type: 'REFUND_EMPLOYER'; escrowId: string; toEmployerId: string; amount: number }
  | { type: 'APPEND_AUDIT'; event: { actor: string; entityType: string; entityId: string; eventType: string; payload: Record<string, unknown> } }
  | { type: 'RECALCULATE_SHADOW'; subjectType: 'Worker' | 'Employer'; subjectId: string }
  | { type: 'ESCALATE_DISPUTE'; matchId: string; reason: string };
