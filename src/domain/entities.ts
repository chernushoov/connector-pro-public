// ═══════════════════════════════════════════════════════════════
// CONNECTOR 2036 — DOMAIN ENTITIES
// System distributes people, time, and money. Not an "app".
// ═══════════════════════════════════════════════════════════════

// ─── Enums ────────────────────────────────────────────────────

export enum MatchState {
  CANDIDATE = 'CANDIDATE',
  OBSERVED = 'OBSERVED',
  RESERVED = 'RESERVED',
  LOCKED = 'LOCKED',
  ACTIVE = 'ACTIVE',
  VERIFIED = 'VERIFIED',
  SETTLED = 'SETTLED',
  ARCHIVED = 'ARCHIVED',
  FAILED = 'FAILED',
}

export enum JobState {
  DRAFT = 'DRAFT',
  OPEN = 'OPEN',
  RESERVING = 'RESERVING',
  LOCKED = 'LOCKED',
  IN_PROGRESS = 'IN_PROGRESS',
  AWAITING_VERIFICATION = 'AWAITING_VERIFICATION',
  PAID_OUT = 'PAID_OUT',
  CLOSED = 'CLOSED',
}

export enum EscrowState {
  NOT_FUNDED = 'NOT_FUNDED',
  FUNDED = 'FUNDED',
  HOLD = 'HOLD',
  RELEASABLE = 'RELEASABLE',
  RELEASED = 'RELEASED',
  DISPUTED = 'DISPUTED',
  REFUNDED = 'REFUNDED',
}

export enum VerificationState {
  NONE = 'NONE',
  PENDING = 'PENDING',
  PARTIAL = 'PARTIAL',
  CONFIRMED = 'CONFIRMED',
  REJECTED = 'REJECTED',
}

export enum TrustTier {
  BRONZE = 'BRONZE',
  SILVER = 'SILVER',
  GOLD = 'GOLD',
  PLATINUM = 'PLATINUM',
}

export enum WorkerStatus {
  IDLE = 'IDLE',
  RESERVED = 'RESERVED',
  ACTIVE = 'ACTIVE',
  SUSPENDED = 'SUSPENDED',
}

export enum PenaltyType {
  SILENCE_AUTO_DECLINE = 'SILENCE_AUTO_DECLINE',
  MANUAL_CANCEL = 'MANUAL_CANCEL',
  LATE_RESPONSE = 'LATE_RESPONSE',
  NO_SHOW = 'NO_SHOW',
  EMPLOYER_UNFUNDED_LOCK = 'EMPLOYER_UNFUNDED_LOCK',
  VERIFICATION_FAILED = 'VERIFICATION_FAILED',
  DISPUTE_LOST = 'DISPUTE_LOST',
}

export enum ActorType {
  SYSTEM = 'SYSTEM',
  WORKER = 'WORKER',
  EMPLOYER = 'EMPLOYER',
}

export enum NotificationTone {
  ORDER = 'ORDER',        // "You are reserved for 90 minutes"
  WARNING = 'WARNING',    // "Decline will reduce availability"
  CONSEQUENCE = 'CONSEQUENCE', // "Silence interpreted as decline"
  CONFIRM = 'CONFIRM',   // "Escrow funded. Shift started."
}

// ─── Shadow Profile ───────────────────────────────────────────

export interface ShadowProfile {
  reliabilityScore: number;    // 0..100
  latencyScore: number;        // 0..100 (how fast they respond)
  silenceRatio: number;        // 0..1 (% of ignored reservations)
  conflictHistoryScore: number; // 0..100 (disputes, penalties)
  paymentFrictionScore: number; // 0..100 (escrow issues)
  trustTier: TrustTier;
}

// ─── Core Entities ────────────────────────────────────────────

export interface Worker {
  id: string;
  name: string;
  phone: string;
  skills: string[];
  city: string;
  shadow: ShadowProfile;
  status: WorkerStatus;
  createdAt: number;
}

export interface Employer {
  id: string;
  companyName: string;
  contactPhone: string;
  billingStatus: 'active' | 'suspended' | 'blocked';
  shadow: ShadowProfile;
  createdAt: number;
}

export interface Job {
  id: string;
  title: string;
  location: { lat: number; lng: number; address: string };
  startAt: number;       // unix timestamp
  endAt: number;
  payRate: number;       // per hour
  currency: string;
  requirements: string[];
  employerId: string;
  state: JobState;
  createdAt: number;
}

export interface Match {
  id: string;
  jobId: string;
  workerId: string;
  employerId: string;
  state: MatchState;
  reservedUntil: number | null;    // timestamp
  lockExpiresAt: number | null;    // timestamp
  settledAt: number | null;
  createdAt: number;
}

export interface Escrow {
  id: string;
  jobId: string;
  matchId: string;
  amount: number;
  currency: string;
  state: EscrowState;
  holdReason: string | null;
  fundedAt: number | null;
  releasedAt: number | null;
  createdAt: number;
}

export interface Verification {
  id: string;
  jobId: string;
  matchId: string;
  workerId: string;
  state: VerificationState;
  signals: VerificationSignal[];
  deadline: number | null;   // timestamp
  completedAt: number | null;
  createdAt: number;
}

export interface VerificationSignal {
  type: 'geo_checkin' | 'employer_confirm' | 'photo_proof' | 'time_log';
  receivedAt: number;
  value: unknown;
}

export interface Penalty {
  id: string;
  subjectType: 'Worker' | 'Employer';
  subjectId: string;
  type: PenaltyType;
  weight: number;          // 1..100, severity
  reason: string;
  createdAt: number;
  expiresAt: number;       // timestamp, penalties decay
  appliedToMatchId: string | null;
}

export interface AuditEvent {
  id: string;
  timestamp: number;
  actor: ActorType;
  entityType: 'Match' | 'Job' | 'Escrow' | 'Verification' | 'Worker' | 'Employer' | 'Penalty';
  entityId: string;
  eventType: string;
  payload: Record<string, unknown>;
}

// ─── Notification (system order) ──────────────────────────────

export interface SystemNotification {
  id: string;
  recipientType: 'Worker' | 'Employer';
  recipientId: string;
  tone: NotificationTone;
  message: string;
  relatedMatchId: string | null;
  createdAt: number;
  readAt: number | null;
}

// ─── Context for Rules Engine ─────────────────────────────────

export interface MatchContext {
  match: Match;
  job: Job;
  worker: Worker;
  employer: Employer;
  escrow: Escrow | null;
  verification: Verification | null;
  activePenalties: Penalty[];
  now: number;
}
