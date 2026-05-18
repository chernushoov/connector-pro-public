// ═══════════════════════════════════════════════════════════════
// CONNECTOR 2036 — NOTIFICATION SERVICE
// Notifications are not requests. They are orders.
// Tone: calm pressure. Not emotions. Not suggestions.
// ═══════════════════════════════════════════════════════════════

import { NotificationService } from '../fsm/orchestrator';
import { SystemNotification, NotificationTone } from '../domain/entities';

// ─── Notification Queue ───────────────────────────────────────

export interface NotificationEntry {
  id: string;
  recipientType: 'Worker' | 'Employer';
  recipientId: string;
  message: string;
  tone: NotificationTone;
  timestamp: number;
  read: boolean;
  matchId?: string;
}

// ─── In-Memory Notification Service ──────────────────────────

export class InMemoryNotificationService implements NotificationService {
  private queue: NotificationEntry[] = [];
  private idCounter = 0;
  private listeners: Array<(entry: NotificationEntry) => void> = [];

  notify(
    recipientType: 'Worker' | 'Employer',
    recipientId: string,
    message: string,
    tone: string,
  ): void {
    const entry: NotificationEntry = {
      id: `notif_${++this.idCounter}`,
      recipientType,
      recipientId,
      message,
      tone: tone as NotificationTone,
      timestamp: Date.now(),
      read: false,
    };

    this.queue.push(entry);

    // Notify listeners
    for (const listener of this.listeners) {
      listener(entry);
    }
  }

  // ─── Query ──────────────────────────────────────────────

  getUnread(recipientId: string): NotificationEntry[] {
    return this.queue.filter(n => n.recipientId === recipientId && !n.read);
  }

  getAll(recipientId: string): NotificationEntry[] {
    return this.queue.filter(n => n.recipientId === recipientId);
  }

  getRecent(recipientId: string, limit: number = 10): NotificationEntry[] {
    return this.getAll(recipientId)
      .sort((a, b) => b.timestamp - a.timestamp)
      .slice(0, limit);
  }

  markRead(notificationId: string): void {
    const entry = this.queue.find(n => n.id === notificationId);
    if (entry) entry.read = true;
  }

  markAllRead(recipientId: string): void {
    this.queue
      .filter(n => n.recipientId === recipientId)
      .forEach(n => { n.read = true; });
  }

  // ─── Subscribe ──────────────────────────────────────────

  subscribe(listener: (entry: NotificationEntry) => void): () => void {
    this.listeners.push(listener);
    return () => {
      this.listeners = this.listeners.filter(l => l !== listener);
    };
  }

  // ─── Clear (for testing) ────────────────────────────────

  clear(): void {
    this.queue = [];
  }
}

// ─── Message Templates ────────────────────────────────────────

export const SYSTEM_MESSAGES = {
  // RESERVED state
  RESERVED: (minutes: number) =>
    `You are reserved for ${minutes} minutes. Confirm presence.`,
  RESERVE_CONSEQUENCE:
    `Silence will be interpreted as decline. Rating impact: -8.`,

  // LOCKED state
  FUND_ESCROW: (minutes: number) =>
    `Worker locked. Fund escrow within ${minutes} minutes.`,
  FUND_CONSEQUENCE:
    `Failure to fund will release worker and apply penalty.`,

  // ACTIVE state
  SHIFT_STARTED:
    `Shift started. Escrow funded. Proceed to location.`,
  SHIFT_IN_PROGRESS:
    `Shift in progress. Funds secured in escrow.`,

  // VERIFICATION
  VERIFICATION_PENDING:
    `Shift ended. Awaiting employer verification. Funds in hold.`,
  VERIFICATION_CONFIRMED:
    `Verification confirmed. Funds releasing.`,

  // SETTLED
  PAYMENT_RELEASED: (amount: number) =>
    `Payment released: ${amount}. Shift complete.`,

  // PENALTIES
  SILENCE_PENALTY:
    `Reservation expired. Silence penalty applied. Availability reduced.`,
  DECLINE_PENALTY:
    `Decline recorded. Trust tier impact applied to next 7 offers.`,
  UNFUNDED_PENALTY:
    `Escrow not funded. Penalty applied. Temporary lock restriction.`,

  // GENERIC
  DISPUTE_OPENED:
    `Dispute filed. Funds frozen until resolution.`,
  DISPUTE_RESOLVED_WORKER:
    `Dispute resolved in your favor. Funds releasing.`,
  DISPUTE_RESOLVED_EMPLOYER:
    `Dispute resolved. Funds refunded to employer.`,
} as const;

// ─── Factory ──────────────────────────────────────────────────

export function createNotificationService(): InMemoryNotificationService {
  return new InMemoryNotificationService();
}
