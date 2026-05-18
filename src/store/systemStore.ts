// ═══════════════════════════════════════════════════════════════
// CONNECTOR 2036 — SYSTEM STORE
// The brain's memory. Holds all entities. Drives the FSM.
// UI reads from here. UI does NOT write here directly.
// ═══════════════════════════════════════════════════════════════

import { create } from 'zustand';
import { devtools } from 'zustand/middleware';
import { immer } from 'zustand/middleware/immer';

import {
  Match,
  Job,
  Escrow,
  Worker,
  Employer,
  AuditEvent,
  Penalty,
  Verification,
  MatchState,
  MatchContext,
  ShadowProfile,
  TrustTier,
  WorkerStatus,
} from '../domain/entities';
import { MatchEvent } from '../domain/events';
import { SystemStore } from '../fsm/orchestrator';
import { Orchestrator, createOrchestrator } from '../fsm/orchestrator';
import { createTimerService, InMemoryTimerService } from '../services/timerService';
import { createNotificationService, InMemoryNotificationService, NotificationEntry } from '../services/notificationService';
import { createPaymentService, InMemoryPaymentService } from '../services/escrowService';
import { decideNextAction, getUserView, DecisionResult } from '../rules/decideNextAction';
import { getActivePenalties } from '../rules/penalties';

// ─── Store State Interface ────────────────────────────────────

interface SystemState {
  // Entities
  matches: Record<string, Match>;
  jobs: Record<string, Job>;
  escrows: Record<string, Escrow>;
  workers: Record<string, Worker>;
  employers: Record<string, Employer>;
  verifications: Record<string, Verification>;
  auditEvents: AuditEvent[];
  penalties: Penalty[];
  notifications: NotificationEntry[];

  // Current user context
  currentUserId: string | null;
  currentUserType: 'Worker' | 'Employer' | null;

  // Active match for current user
  activeMatchId: string | null;

  // System clock (can be mocked for testing)
  systemTime: number;

  // Orchestrator reference (not serialized)
  _orchestrator: Orchestrator | null;
  _timers: InMemoryTimerService | null;
  _notifications: InMemoryNotificationService | null;
  _payments: InMemoryPaymentService | null;
}

interface SystemActions {
  // Initialization
  initialize: () => void;

  // System events (triggered by orchestrator)
  processEvent: (matchId: string, event: MatchEvent) => { accepted: boolean; newState: MatchState };
  tick: () => void;

  // User actions (the few allowed ones)
  sendPresencePing: (matchId: string) => { accepted: boolean; newState: MatchState };
  decline: (matchId: string) => { accepted: boolean; newState: MatchState };
  fundEscrow: (matchId: string, amount: number) => { accepted: boolean; newState: MatchState };
  openDispute: (matchId: string) => { accepted: boolean; newState: MatchState };

  // Entity management
  addMatch: (match: Match) => void;
  addJob: (job: Job) => void;
  addEscrow: (escrow: Escrow) => void;
  addWorker: (worker: Worker) => void;
  addEmployer: (employer: Employer) => void;

  // User context
  setCurrentUser: (userId: string, type: 'Worker' | 'Employer') => void;
  setActiveMatch: (matchId: string | null) => void;

  // Queries
  getMatchContext: (matchId: string) => MatchContext | null;
  getUserDecision: () => DecisionResult | null;
  getActiveMatchForUser: (userId: string) => Match | null;
  getUserNotifications: () => NotificationEntry[];
  getUserAuditTrail: () => AuditEvent[];

  // Time
  advanceTime: (ms: number) => void;
}

type SystemStoreType = SystemState & SystemActions;

// ─── Store Implementation ─────────────────────────────────────

export const useSystemStore = create<SystemStoreType>()(
  devtools(
    immer((set, get) => {
      // ─── SystemStore interface adapter ──────────────────
      const storeAdapter: SystemStore = {
        getMatch: (id) => get().matches[id] || null,
        getJob: (id) => get().jobs[id] || null,
        getEscrow: (matchId) => {
          const escrows = get().escrows;
          return Object.values(escrows).find(e => e.matchId === matchId) || null;
        },
        getWorker: (id) => get().workers[id] || null,
        getEmployer: (id) => get().employers[id] || null,
        getAuditEvents: (entityId) =>
          get().auditEvents.filter(e => e.entityId === entityId),
        getPenalties: (subjectId) =>
          get().penalties.filter(p => p.subjectId === subjectId),
        getAllActiveMatches: () => {
          const matches = get().matches;
          const terminalStates: MatchState[] = [MatchState.ARCHIVED, MatchState.FAILED];
          return Object.values(matches).filter(m => !terminalStates.includes(m.state));
        },

        updateMatch: (id, updates) => {
          set((state) => {
            if (state.matches[id]) {
              Object.assign(state.matches[id], updates);
            }
          });
        },
        updateJob: (id, updates) => {
          set((state) => {
            if (state.jobs[id]) {
              Object.assign(state.jobs[id], updates);
            }
          });
        },
        updateEscrow: (id, updates) => {
          set((state) => {
            if (state.escrows[id]) {
              Object.assign(state.escrows[id], updates);
            }
          });
        },
        updateWorker: (id, updates) => {
          set((state) => {
            if (state.workers[id]) {
              Object.assign(state.workers[id], updates);
            }
          });
        },
        updateEmployer: (id, updates) => {
          set((state) => {
            if (state.employers[id]) {
              Object.assign(state.employers[id], updates);
            }
          });
        },
        appendAudit: (event) => {
          set((state) => {
            state.auditEvents.push({
              ...event,
              id: `audit_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
              timestamp: get().systemTime || Date.now(),
            } as AuditEvent);
          });
        },
        addPenalty: (penalty) => {
          set((state) => {
            state.penalties.push(penalty);
          });
        },

        generateId: () => `id_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
        now: () => get().systemTime || Date.now(),
      };

      return {
        // Initial state
        matches: {},
        jobs: {},
        escrows: {},
        workers: {},
        employers: {},
        verifications: {},
        auditEvents: [],
        penalties: [],
        notifications: [],
        currentUserId: null,
        currentUserType: null,
        activeMatchId: null,
        systemTime: Date.now(),
        _orchestrator: null,
        _timers: null,
        _notifications: null,
        _payments: null,

        // ─── Initialize ───────────────────────────────────
        initialize: () => {
          const timers = createTimerService();
          const notifications = createNotificationService();
          const payments = createPaymentService();

          // Subscribe to notifications
          notifications.subscribe((entry) => {
            set((state) => {
              state.notifications.push(entry);
            });
          });

          const orchestrator = createOrchestrator(storeAdapter, timers, notifications, payments);

          set((state) => {
            state._orchestrator = orchestrator as any;
            state._timers = timers as any;
            state._notifications = notifications as any;
            state._payments = payments as any;
          });
        },

        // ─── Process Event ────────────────────────────────
        processEvent: (matchId, event) => {
          const orchestrator = get()._orchestrator as unknown as Orchestrator;
          if (!orchestrator) {
            get().initialize();
            return { accepted: false, newState: MatchState.FAILED };
          }
          return orchestrator.processEvent(matchId, event);
        },

        // ─── System Tick ──────────────────────────────────
        tick: () => {
          const orchestrator = get()._orchestrator as unknown as Orchestrator;
          if (orchestrator) {
            orchestrator.tick();
          }
        },

        // ─── User Actions ─────────────────────────────────
        sendPresencePing: (matchId) => {
          const orchestrator = get()._orchestrator as unknown as Orchestrator;
          if (!orchestrator) return { accepted: false, newState: MatchState.FAILED };
          return orchestrator.handleUserAction(matchId, 'SEND_PRESENCE_PING');
        },

        decline: (matchId) => {
          const orchestrator = get()._orchestrator as unknown as Orchestrator;
          if (!orchestrator) return { accepted: false, newState: MatchState.FAILED };
          return orchestrator.handleUserAction(matchId, 'DECLINE');
        },

        fundEscrow: (matchId, amount) => {
          const orchestrator = get()._orchestrator as unknown as Orchestrator;
          if (!orchestrator) return { accepted: false, newState: MatchState.FAILED };
          return orchestrator.handleUserAction(matchId, 'FUND_ESCROW');
        },

        openDispute: (matchId) => {
          const orchestrator = get()._orchestrator as unknown as Orchestrator;
          if (!orchestrator) return { accepted: false, newState: MatchState.FAILED };
          return orchestrator.handleUserAction(matchId, 'OPEN_DISPUTE');
        },

        // ─── Entity Management ────────────────────────────
        addMatch: (match) => set((state) => { state.matches[match.id] = match; }),
        addJob: (job) => set((state) => { state.jobs[job.id] = job; }),
        addEscrow: (escrow) => set((state) => { state.escrows[escrow.id] = escrow; }),
        addWorker: (worker) => set((state) => { state.workers[worker.id] = worker; }),
        addEmployer: (employer) => set((state) => { state.employers[employer.id] = employer; }),

        // ─── User Context ─────────────────────────────────
        setCurrentUser: (userId, type) => set((state) => {
          state.currentUserId = userId;
          state.currentUserType = type;
        }),

        setActiveMatch: (matchId) => set((state) => {
          state.activeMatchId = matchId;
        }),

        // ─── Queries ──────────────────────────────────────
        getMatchContext: (matchId) => {
          const state = get();
          const match = state.matches[matchId];
          if (!match) return null;

          const job = state.jobs[match.jobId];
          const worker = state.workers[match.workerId];
          const employer = state.employers[match.employerId];
          if (!job || !worker || !employer) return null;

          const escrow = Object.values(state.escrows).find(e => e.matchId === matchId) || null;
          const verification = Object.values(state.verifications).find(v => v.matchId === matchId) || null;
          const activePens = getActivePenalties(
            state.penalties.filter(p => p.subjectId === worker.id),
            state.systemTime,
          );

          return {
            match,
            job,
            worker,
            employer,
            escrow,
            verification,
            activePenalties: activePens,
            now: state.systemTime,
          };
        },

        getUserDecision: () => {
          const state = get();
          if (!state.activeMatchId) return null;
          const ctx = get().getMatchContext(state.activeMatchId);
          if (!ctx) return null;
          return decideNextAction(ctx);
        },

        getActiveMatchForUser: (userId) => {
          const matches = get().matches;
          const terminalStates: MatchState[] = [MatchState.ARCHIVED, MatchState.FAILED];
          return Object.values(matches).find(
            m => (m.workerId === userId || m.employerId === userId) && !terminalStates.includes(m.state),
          ) || null;
        },

        getUserNotifications: () => {
          const state = get();
          if (!state.currentUserId) return [];
          return state.notifications.filter(n => n.recipientId === state.currentUserId);
        },

        getUserAuditTrail: () => {
          const state = get();
          if (!state.currentUserId) return [];
          return state.auditEvents.filter(e => {
            const match = state.matches[e.entityId];
            if (match) {
              return match.workerId === state.currentUserId || match.employerId === state.currentUserId;
            }
            return e.entityId === state.currentUserId;
          });
        },

        // ─── Time Control ─────────────────────────────────
        advanceTime: (ms) => set((state) => {
          state.systemTime += ms;
        }),
      };
    }),
    { name: 'SystemStore2036' },
  ),
);

// ─── Selector Hooks ───────────────────────────────────────────

export const useActiveMatch = () =>
  useSystemStore((state) => {
    if (!state.activeMatchId) return null;
    return state.matches[state.activeMatchId] || null;
  });

export const useActiveMatchState = () =>
  useSystemStore((state) => {
    if (!state.activeMatchId) return null;
    const match = state.matches[state.activeMatchId];
    return match?.state || null;
  });

export const useCurrentDecision = () =>
  useSystemStore((state) => state.getUserDecision());

export const useUserNotifications = () =>
  useSystemStore((state) => state.getUserNotifications());

export const useUserAuditTrail = () =>
  useSystemStore((state) => state.getUserAuditTrail());

export const useActiveEscrow = () =>
  useSystemStore((state) => {
    if (!state.activeMatchId) return null;
    return Object.values(state.escrows).find(e => e.matchId === state.activeMatchId) || null;
  });

export const useCurrentWorker = () =>
  useSystemStore((state) => {
    if (!state.currentUserId) return null;
    return state.workers[state.currentUserId] || null;
  });

export const useCurrentEmployer = () =>
  useSystemStore((state) => {
    if (!state.currentUserId) return null;
    return state.employers[state.currentUserId] || null;
  });
