// ═══════════════════════════════════════════════════════════════
// CONNECTOR 2036 — ORCHESTRATOR
// Executes side effects produced by FSM transitions.
// FSM is pure. Orchestrator is impure. That's the separation.
// ═══════════════════════════════════════════════════════════════

import { SideEffect, MatchEvent } from '../domain/events';
import {
  Match,
  Job,
  Escrow,
  Worker,
  Employer,
  AuditEvent,
  Penalty,
  MatchContext,
  MatchState,
  PenaltyType,
  ActorType,
} from '../domain/entities';
import { transitionMatch } from './matchFsm';
import { decideNextActions } from '../rules/decideNextAction';
import { computeShadowProfile } from '../rules/scoring';
import { createPenalty, getActivePenalties } from '../rules/penalties';

// ─── Store Interface (what the orchestrator needs) ────────────

export interface SystemStore {
  // Reads
  getMatch(id: string): Match | null;
  getJob(id: string): Job | null;
  getEscrow(matchId: string): Escrow | null;
  getWorker(id: string): Worker | null;
  getEmployer(id: string): Employer | null;
  getAuditEvents(entityId: string): AuditEvent[];
  getPenalties(subjectId: string): Penalty[];
  getAllActiveMatches(): Match[];

  // Writes
  updateMatch(id: string, updates: Partial<Match>): void;
  updateJob(id: string, updates: Partial<Job>): void;
  updateEscrow(id: string, updates: Partial<Escrow>): void;
  updateWorker(id: string, updates: Partial<Worker>): void;
  updateEmployer(id: string, updates: Partial<Employer>): void;
  appendAudit(event: Omit<AuditEvent, 'id' | 'timestamp'>): void;
  addPenalty(penalty: Penalty): void;

  // ID generation
  generateId(): string;
  now(): number;
}

// ─── Service Interfaces ───────────────────────────────────────

export interface TimerService {
  setTimer(id: string, durationMs: number, callback: () => void): void;
  cancelTimer(id: string): void;
}

export interface NotificationService {
  notify(recipientType: 'Worker' | 'Employer', recipientId: string, message: string, tone: string): void;
}

export interface PaymentService {
  releaseFunds(escrowId: string, toWorkerId: string, amount: number): Promise<boolean>;
  refund(escrowId: string, toEmployerId: string, amount: number): Promise<boolean>;
}

// ─── Orchestrator ─────────────────────────────────────────────

export class Orchestrator {
  constructor(
    private store: SystemStore,
    private timers: TimerService,
    private notifications: NotificationService,
    private payments: PaymentService,
  ) {}

  /**
   * Process a single event on a match.
   * This is the main entry point.
   */
  processEvent(matchId: string, event: MatchEvent): { accepted: boolean; newState: MatchState; effects: SideEffect[] } {
    const ctx = this.buildContext(matchId);
    if (!ctx) {
      return { accepted: false, newState: MatchState.FAILED, effects: [] };
    }

    const result = transitionMatch(ctx, event);

    if (result.accepted) {
      // Update match state
      this.store.updateMatch(matchId, { state: result.toState });

      // Execute side effects
      this.executeSideEffects(result.effects);
    }

    return {
      accepted: result.accepted,
      newState: result.toState,
      effects: result.effects,
    };
  }

  /**
   * System tick — runs periodically to check timeouts and trigger system actions.
   */
  tick(): void {
    const matches = this.store.getAllActiveMatches();
    const contexts: MatchContext[] = [];

    for (const match of matches) {
      const ctx = this.buildContext(match.id);
      if (ctx) contexts.push(ctx);
    }

    const actions = decideNextActions(contexts);

    for (const action of actions) {
      this.processEvent(action.matchId, action.event);
    }
  }

  /**
   * Handle a user action (presence ping, decline, fund escrow, etc.)
   */
  handleUserAction(matchId: string, actionType: string): { accepted: boolean; newState: MatchState } {
    const now = this.store.now();

    let event: MatchEvent;
    switch (actionType) {
      case 'SEND_PRESENCE_PING':
        event = { type: 'WORKER_PRESENCE_PING', timestamp: now };
        // After presence ping, system can lock
        const pingResult = this.processEvent(matchId, { type: 'SYSTEM_LOCK_ON_SIGNAL', timestamp: now });
        return { accepted: pingResult.accepted, newState: pingResult.newState };

      case 'DECLINE':
        event = { type: 'WORKER_MANUAL_DECLINE', timestamp: now };
        break;

      case 'FUND_ESCROW':
        event = { type: 'ESCROW_FUNDED', timestamp: now };
        break;

      case 'OPEN_DISPUTE':
        event = { type: 'DISPUTE_OPENED', timestamp: now, openedBy: 'Worker' };
        break;

      default:
        return { accepted: false, newState: MatchState.FAILED };
    }

    const result = this.processEvent(matchId, event);
    return { accepted: result.accepted, newState: result.newState };
  }

  // ─── Side Effect Execution ────────────────────────────────

  private executeSideEffects(effects: SideEffect[]): void {
    for (const effect of effects) {
      this.executeSingleEffect(effect);
    }
  }

  private executeSingleEffect(effect: SideEffect): void {
    switch (effect.type) {
      case 'NOTIFY_WORKER':
        this.notifications.notify('Worker', effect.workerId, effect.message, effect.tone);
        break;

      case 'NOTIFY_EMPLOYER':
        this.notifications.notify('Employer', effect.employerId, effect.message, effect.tone);
        break;

      case 'APPLY_PENALTY': {
        const subject = effect.subjectType === 'Worker'
          ? this.store.getWorker(effect.subjectId)
          : this.store.getEmployer(effect.subjectId);

        if (subject) {
          const tier = subject.shadow?.trustTier || 'BRONZE';
          const penalty = createPenalty(
            this.store.generateId(),
            effect.subjectType,
            effect.subjectId,
            effect.penaltyType as PenaltyType,
            tier as any,
            this.store.now(),
          );
          this.store.addPenalty(penalty);
        }
        break;
      }

      case 'SET_TIMER':
        this.timers.setTimer(effect.timerId, effect.durationMs, () => {
          this.processEvent(effect.matchId, effect.eventOnExpiry);
        });
        break;

      case 'CANCEL_TIMER':
        this.timers.cancelTimer(effect.timerId);
        break;

      case 'UPDATE_MATCH':
        this.store.updateMatch(effect.matchId, effect.updates as Partial<Match>);
        break;

      case 'UPDATE_JOB':
        this.store.updateJob(effect.jobId, effect.updates as Partial<Job>);
        break;

      case 'UPDATE_ESCROW':
        this.store.updateEscrow(effect.escrowId, effect.updates as Partial<Escrow>);
        break;

      case 'UPDATE_WORKER':
        this.store.updateWorker(effect.workerId, effect.updates as Partial<Worker>);
        break;

      case 'RELEASE_FUNDS':
        this.payments.releaseFunds(effect.escrowId, effect.toWorkerId, effect.amount);
        break;

      case 'REFUND_EMPLOYER':
        this.payments.refund(effect.escrowId, effect.toEmployerId, effect.amount);
        break;

      case 'APPEND_AUDIT':
        this.store.appendAudit({
          actor: effect.event.actor as ActorType,
          entityType: effect.event.entityType as any,
          entityId: effect.event.entityId,
          eventType: effect.event.eventType,
          payload: effect.event.payload,
        });
        break;

      case 'RECALCULATE_SHADOW': {
        const events = this.store.getAuditEvents(effect.subjectId);
        const penalties = this.store.getPenalties(effect.subjectId);
        const now = this.store.now();
        const newShadow = computeShadowProfile(events, penalties, now);

        if (effect.subjectType === 'Worker') {
          this.store.updateWorker(effect.subjectId, { shadow: newShadow } as any);
        } else {
          this.store.updateEmployer(effect.subjectId, { shadow: newShadow } as any);
        }
        break;
      }

      case 'ESCALATE_DISPUTE':
        // In production: trigger dispute workflow, notify admins
        this.store.appendAudit({
          actor: ActorType.SYSTEM,
          entityType: 'Match',
          entityId: effect.matchId,
          eventType: 'DISPUTE_ESCALATED',
          payload: { reason: effect.reason },
        });
        break;
    }
  }

  // ─── Context Builder ──────────────────────────────────────

  private buildContext(matchId: string): MatchContext | null {
    const match = this.store.getMatch(matchId);
    if (!match) return null;

    const job = this.store.getJob(match.jobId);
    const worker = this.store.getWorker(match.workerId);
    const employer = this.store.getEmployer(match.employerId);

    if (!job || !worker || !employer) return null;

    const escrow = this.store.getEscrow(matchId);
    const penalties = this.store.getPenalties(worker.id);
    const now = this.store.now();

    return {
      match,
      job,
      worker,
      employer,
      escrow,
      verification: null, // loaded separately when needed
      activePenalties: getActivePenalties(penalties, now),
      now,
    };
  }
}

// ─── Factory ──────────────────────────────────────────────────

export function createOrchestrator(
  store: SystemStore,
  timers: TimerService,
  notifications: NotificationService,
  payments: PaymentService,
): Orchestrator {
  return new Orchestrator(store, timers, notifications, payments);
}
