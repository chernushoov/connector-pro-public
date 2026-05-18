// ═══════════════════════════════════════════════════════════════
// CONNECTOR 2036 — SERVER-SIDE ORCHESTRATOR
// Bridges FSM logic to real database (Prisma).
// Runs on server only (API routes, cron jobs).
// ═══════════════════════════════════════════════════════════════

import { db } from './db';
import { transitionMatch } from '../fsm/matchFsm';
import { MatchState, MatchContext, TrustTier } from '../domain/entities';
import { MatchEvent, SideEffect, TIMEOUTS } from '../domain/events';
import { getActivePenalties, createPenalty } from '../rules/penalties';
import { computeShadowProfile } from '../rules/scoring';
import { decideNextActions } from '../rules/decideNextAction';
import { sendSystemNotification } from './pushNotifications';
import { captureEscrow, refundEscrow, isStripeConfigured } from '../services/stripeService';

// ─── Build Context from DB ────────────────────────────────────

export async function buildMatchContext(matchId: string): Promise<MatchContext | null> {
  const match = await db.match.findUnique({
    where: { id: matchId },
    include: {
      job: true,
      worker: true,
      employer: true,
      escrow: true,
      verification: true,
    },
  });

  if (!match) return null;

  const penalties = await db.penalty.findMany({
    where: {
      workerId: match.workerId,
      expiresAt: { gt: new Date() },
    },
  });

  const now = Date.now();

  return {
    match: {
      id: match.id,
      jobId: match.jobId,
      workerId: match.workerId,
      employerId: match.employerId,
      state: match.state as any,
      reservedUntil: match.reservedUntil?.getTime() || null,
      lockExpiresAt: match.lockExpiresAt?.getTime() || null,
      settledAt: match.settledAt?.getTime() || null,
      createdAt: match.createdAt.getTime(),
    },
    job: {
      id: match.job.id,
      title: match.job.title,
      location: { lat: match.job.locationLat, lng: match.job.locationLng, address: match.job.address },
      startAt: match.job.startAt.getTime(),
      endAt: match.job.endAt.getTime(),
      payRate: match.job.payRate,
      currency: match.job.currency,
      requirements: match.job.requirements,
      employerId: match.job.employerId,
      state: match.job.state as any,
      createdAt: match.job.createdAt.getTime(),
    },
    worker: {
      id: match.worker.id,
      name: match.worker.name,
      phone: match.worker.phone,
      skills: match.worker.skills,
      city: match.worker.city,
      shadow: {
        reliabilityScore: match.worker.reliabilityScore,
        latencyScore: match.worker.latencyScore,
        silenceRatio: match.worker.silenceRatio,
        conflictHistoryScore: match.worker.conflictHistoryScore,
        paymentFrictionScore: match.worker.paymentFrictionScore,
        trustTier: match.worker.trustTier as TrustTier,
      },
      status: match.worker.status as any,
      createdAt: match.worker.createdAt.getTime(),
    },
    employer: {
      id: match.employer.id,
      companyName: match.employer.companyName,
      contactPhone: match.employer.contactPhone || match.employer.phone,
      billingStatus: match.employer.billingStatus.toLowerCase() as any,
      shadow: {
        reliabilityScore: match.employer.reliabilityScore,
        latencyScore: match.employer.latencyScore,
        silenceRatio: match.employer.silenceRatio,
        conflictHistoryScore: match.employer.conflictHistoryScore,
        paymentFrictionScore: match.employer.paymentFrictionScore,
        trustTier: match.employer.trustTier as TrustTier,
      },
      createdAt: match.employer.createdAt.getTime(),
    },
    escrow: match.escrow ? {
      id: match.escrow.id,
      jobId: match.escrow.jobId,
      matchId: match.escrow.matchId,
      amount: match.escrow.amount,
      currency: match.escrow.currency,
      state: match.escrow.state as any,
      holdReason: match.escrow.holdReason,
      fundedAt: match.escrow.fundedAt?.getTime() || null,
      releasedAt: match.escrow.releasedAt?.getTime() || null,
      createdAt: match.escrow.createdAt.getTime(),
    } : null,
    verification: match.verification ? {
      id: match.verification.id,
      jobId: match.jobId,
      matchId: match.verification.matchId,
      workerId: match.workerId,
      state: match.verification.state as any,
      signals: match.verification.signals as any[] || [],
      deadline: match.verification.deadline?.getTime() || null,
      completedAt: match.verification.completedAt?.getTime() || null,
      createdAt: match.verification.createdAt.getTime(),
    } : null,
    activePenalties: penalties.map(p => ({
      id: p.id,
      subjectType: p.subjectType as any,
      subjectId: p.workerId || p.employerId || '',
      type: p.type as any,
      weight: p.weight,
      reason: p.reason,
      createdAt: p.createdAt.getTime(),
      expiresAt: p.expiresAt.getTime(),
      appliedToMatchId: p.matchId,
    })),
    now,
  };
}

// ─── Process Event (main entry point) ─────────────────────────

export async function processMatchEvent(
  matchId: string,
  event: MatchEvent,
): Promise<{ accepted: boolean; newState: MatchState; effects: SideEffect[] }> {
  const ctx = await buildMatchContext(matchId);
  if (!ctx) {
    return { accepted: false, newState: MatchState.FAILED, effects: [] };
  }

  const result = transitionMatch(ctx, event);

  if (result.accepted) {
    // Update match state in DB
    await db.match.update({
      where: { id: matchId },
      data: { state: result.toState },
    });

    // Execute side effects
    await executeSideEffects(result.effects, ctx);
  }

  return {
    accepted: result.accepted,
    newState: result.toState,
    effects: result.effects,
  };
}

// ─── Execute Side Effects ─────────────────────────────────────

async function executeSideEffects(effects: SideEffect[], ctx: MatchContext): Promise<void> {
  for (const effect of effects) {
    await executeSingleEffect(effect, ctx);
  }
}

async function executeSingleEffect(effect: SideEffect, ctx: MatchContext): Promise<void> {
  switch (effect.type) {
    case 'UPDATE_MATCH':
      await db.match.update({
        where: { id: effect.matchId },
        data: convertUpdates(effect.updates),
      });
      break;

    case 'UPDATE_JOB':
      await db.job.update({
        where: { id: effect.jobId },
        data: convertUpdates(effect.updates),
      });
      break;

    case 'UPDATE_ESCROW':
      await db.escrow.update({
        where: { id: effect.escrowId },
        data: convertUpdates(effect.updates),
      });
      break;

    case 'UPDATE_WORKER':
      await db.worker.update({
        where: { id: effect.workerId },
        data: convertUpdates(effect.updates),
      });
      break;

    case 'NOTIFY_WORKER':
      await sendSystemNotification({
        recipientId: effect.workerId,
        recipientType: 'WORKER',
        tone: effect.tone as any,
        message: effect.message,
        matchId: ctx.match.id,
      });
      break;

    case 'NOTIFY_EMPLOYER':
      await sendSystemNotification({
        recipientId: effect.employerId,
        recipientType: 'EMPLOYER',
        tone: effect.tone as any,
        message: effect.message,
        matchId: ctx.match.id,
      });
      break;

    case 'APPLY_PENALTY':
      await db.penalty.create({
        data: {
          subjectType: effect.subjectType as any,
          type: effect.penaltyType as any,
          weight: effect.weight,
          reason: `System penalty: ${effect.penaltyType}`,
          expiresAt: new Date(Date.now() + effect.ttlMs),
          workerId: effect.subjectType === 'Worker' ? effect.subjectId : null,
          employerId: effect.subjectType === 'Employer' ? effect.subjectId : null,
          matchId: ctx.match.id,
        },
      });
      break;

    case 'SET_TIMER':
      await db.systemTimer.create({
        data: {
          matchId: effect.matchId,
          timerType: effect.timerId.split('_')[0], // 'reserve' | 'lock' | 'verification'
          expiresAt: new Date(Date.now() + effect.durationMs),
        },
      });
      break;

    case 'CANCEL_TIMER':
      await db.systemTimer.updateMany({
        where: {
          matchId: ctx.match.id,
          fired: false,
        },
        data: { fired: true },
      });
      break;

    case 'APPEND_AUDIT':
      await db.auditEvent.create({
        data: {
          actor: effect.event.actor as any,
          entityType: effect.event.entityType,
          entityId: effect.event.entityId,
          eventType: effect.event.eventType,
          payload: effect.event.payload as any,
          matchId: ctx.match.id,
          workerId: ctx.worker.id,
          employerId: ctx.employer.id,
        },
      });
      break;

    case 'RECALCULATE_SHADOW': {
      const events = await db.auditEvent.findMany({
        where: effect.subjectType === 'Worker'
          ? { workerId: effect.subjectId }
          : { employerId: effect.subjectId },
        orderBy: { timestamp: 'desc' },
        take: 100,
      });

      const penalties = await db.penalty.findMany({
        where: effect.subjectType === 'Worker'
          ? { workerId: effect.subjectId, expiresAt: { gt: new Date() } }
          : { employerId: effect.subjectId, expiresAt: { gt: new Date() } },
      });

      const auditForScoring = events.map(e => ({
        id: e.id,
        timestamp: e.timestamp.getTime(),
        actor: e.actor as any,
        entityType: e.entityType as any,
        entityId: e.entityId,
        eventType: e.eventType,
        payload: e.payload as any,
      }));

      const penaltiesForScoring = penalties.map(p => ({
        id: p.id,
        subjectType: p.subjectType as any,
        subjectId: p.workerId || p.employerId || '',
        type: p.type as any,
        weight: p.weight,
        reason: p.reason,
        createdAt: p.createdAt.getTime(),
        expiresAt: p.expiresAt.getTime(),
        appliedToMatchId: p.matchId,
      }));

      const newShadow = computeShadowProfile(auditForScoring, penaltiesForScoring, Date.now());

      if (effect.subjectType === 'Worker') {
        await db.worker.update({
          where: { id: effect.subjectId },
          data: {
            reliabilityScore: newShadow.reliabilityScore,
            latencyScore: newShadow.latencyScore,
            silenceRatio: newShadow.silenceRatio,
            conflictHistoryScore: newShadow.conflictHistoryScore,
            paymentFrictionScore: newShadow.paymentFrictionScore,
            trustTier: newShadow.trustTier,
          },
        });
      } else {
        await db.employer.update({
          where: { id: effect.subjectId },
          data: {
            reliabilityScore: newShadow.reliabilityScore,
            latencyScore: newShadow.latencyScore,
            silenceRatio: newShadow.silenceRatio,
            conflictHistoryScore: newShadow.conflictHistoryScore,
            paymentFrictionScore: newShadow.paymentFrictionScore,
            trustTier: newShadow.trustTier,
          },
        });
      }
      break;
    }

    case 'RELEASE_FUNDS':
      if (ctx.escrow) {
        const escrowRecord = await db.escrow.findUnique({ where: { id: effect.escrowId } });
        if (escrowRecord?.stripePaymentIntentId && isStripeConfigured()) {
          const worker = await db.worker.findUnique({ where: { id: ctx.worker.id } });
          if (worker?.stripeAccountId) {
            await captureEscrow(escrowRecord.stripePaymentIntentId, worker.stripeAccountId, escrowRecord.amount);
          }
        }
        await db.escrow.update({
          where: { id: effect.escrowId },
          data: { state: 'RELEASED', releasedAt: new Date() },
        });
      }
      break;

    case 'REFUND_EMPLOYER':
      if (ctx.escrow) {
        const escrowRecord = await db.escrow.findUnique({ where: { id: effect.escrowId } });
        if (escrowRecord?.stripePaymentIntentId && isStripeConfigured()) {
          await refundEscrow(escrowRecord.stripePaymentIntentId);
        }
        await db.escrow.update({
          where: { id: effect.escrowId },
          data: { state: 'REFUNDED' },
        });
      }
      break;

    case 'ESCALATE_DISPUTE':
      await db.auditEvent.create({
        data: {
          actor: 'SYSTEM',
          entityType: 'Match',
          entityId: effect.matchId,
          eventType: 'DISPUTE_ESCALATED',
          payload: { reason: effect.reason } as any,
          matchId: effect.matchId,
        },
      });
      break;
  }
}

// ─── System Tick (run via cron) ───────────────────────────────

export async function systemTick(): Promise<{ processed: number }> {
  // Find expired timers
  const expiredTimers = await db.systemTimer.findMany({
    where: {
      expiresAt: { lte: new Date() },
      fired: false,
    },
  });

  let processed = 0;

  for (const timer of expiredTimers) {
    // Mark as fired
    await db.systemTimer.update({
      where: { id: timer.id },
      data: { fired: true },
    });

    // Determine event type from timer
    let event: MatchEvent;
    const now = Date.now();

    switch (timer.timerType) {
      case 'reserve':
        event = { type: 'TIMEOUT_RESERVED', timestamp: now };
        break;
      case 'lock':
        event = { type: 'TIMEOUT_LOCKED', timestamp: now };
        break;
      case 'verification':
        // Verification timeout → auto-confirm (favor worker)
        event = { type: 'VERIFICATION_CONFIRMED', timestamp: now };
        break;
      default:
        continue;
    }

    const result = await processMatchEvent(timer.matchId, event);
    if (result.accepted) processed++;
  }

  return { processed };
}

// ─── User Action Handler ──────────────────────────────────────

export async function handleUserAction(
  matchId: string,
  action: 'SEND_PRESENCE_PING' | 'DECLINE' | 'FUND_ESCROW' | 'OPEN_DISPUTE',
): Promise<{ accepted: boolean; newState: MatchState }> {
  const now = Date.now();

  let event: MatchEvent;
  switch (action) {
    case 'SEND_PRESENCE_PING':
      // Presence ping → system locks
      event = { type: 'SYSTEM_LOCK_ON_SIGNAL', timestamp: now };
      break;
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

  const result = await processMatchEvent(matchId, event);
  return { accepted: result.accepted, newState: result.newState };
}

// ─── Helpers ──────────────────────────────────────────────────

function convertUpdates(updates: Record<string, unknown>): Record<string, any> {
  const result: Record<string, any> = {};
  for (const [key, value] of Object.entries(updates)) {
    if (key === 'reservedUntil' || key === 'lockExpiresAt' || key === 'settledAt' ||
        key === 'fundedAt' || key === 'releasedAt') {
      result[key] = typeof value === 'number' ? new Date(value) : value;
    } else {
      result[key] = value;
    }
  }
  return result;
}
