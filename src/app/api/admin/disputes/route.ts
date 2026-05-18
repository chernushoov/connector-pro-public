// GET /api/admin/disputes — List open disputes
// POST /api/admin/disputes — Resolve a dispute

import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { verifyAdmin } from '@/lib/adminAuth';
import { processMatchEvent } from '@/lib/serverOrchestrator';
import { sendSystemNotification } from '@/lib/pushNotifications';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  if (!verifyAdmin(req)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  const url = new URL(req.url);
  const status = url.searchParams.get('status') || 'open';

  // Get disputed escrows with match context
  const disputes = await db.escrow.findMany({
    where: { state: status === 'open' ? 'DISPUTED' : { in: ['RELEASED', 'REFUNDED'] } },
    include: {
      match: {
        include: {
          worker: { select: { id: true, name: true, phone: true, trustTier: true } },
          employer: { select: { id: true, companyName: true, phone: true } },
          job: { select: { id: true, title: true, payRate: true, startAt: true, endAt: true } },
          auditEvents: {
            where: { eventType: { contains: 'DISPUTE' } },
            orderBy: { timestamp: 'desc' },
            take: 10,
          },
        },
      },
    },
    orderBy: { updatedAt: 'desc' },
  });

  return NextResponse.json({
    disputes: disputes.map(d => ({
      escrowId: d.id,
      matchId: d.matchId,
      amount: d.amount,
      currency: d.currency,
      state: d.state,
      fundedAt: d.fundedAt,
      worker: d.match.worker,
      employer: d.match.employer,
      job: d.match.job,
      matchState: d.match.state,
      auditTrail: d.match.auditEvents.map(e => ({
        eventType: e.eventType,
        actor: e.actor,
        timestamp: e.timestamp,
        payload: e.payload,
      })),
    })),
  });
}

export async function POST(req: NextRequest) {
  if (!verifyAdmin(req)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  const { escrowId, resolution, reason, penalizeUserId, penalizeUserType } = await req.json();

  if (!escrowId || !resolution) {
    return NextResponse.json({ error: 'escrowId and resolution required' }, { status: 400 });
  }

  const escrow = await db.escrow.findUnique({
    where: { id: escrowId },
    include: { match: true },
  });

  if (!escrow || escrow.state !== 'DISPUTED') {
    return NextResponse.json({ error: 'Dispute not found or already resolved' }, { status: 404 });
  }

  // Resolve based on decision
  if (resolution === 'RELEASE_TO_WORKER') {
    // Worker wins: release funds
    await processMatchEvent(escrow.matchId, {
      type: 'DISPUTE_RESOLVED_RELEASE',
      timestamp: Date.now(),
    });

    await sendSystemNotification({
      recipientId: escrow.match.workerId,
      recipientType: 'WORKER',
      tone: 'CONFIRM',
      message: 'Dispute resolved in your favor. Funds released.',
      matchId: escrow.matchId,
    });

    await sendSystemNotification({
      recipientId: escrow.match.employerId,
      recipientType: 'EMPLOYER',
      tone: 'CONSEQUENCE',
      message: 'Dispute resolved. Funds released to worker.',
      matchId: escrow.matchId,
    });
  } else if (resolution === 'REFUND_TO_EMPLOYER') {
    // Employer wins: refund
    await processMatchEvent(escrow.matchId, {
      type: 'DISPUTE_RESOLVED_REFUND',
      timestamp: Date.now(),
    });

    await sendSystemNotification({
      recipientId: escrow.match.employerId,
      recipientType: 'EMPLOYER',
      tone: 'CONFIRM',
      message: 'Dispute resolved. Funds refunded.',
      matchId: escrow.matchId,
    });

    await sendSystemNotification({
      recipientId: escrow.match.workerId,
      recipientType: 'WORKER',
      tone: 'CONSEQUENCE',
      message: 'Dispute resolved against you. No payout.',
      matchId: escrow.matchId,
    });
  } else if (resolution === 'SPLIT') {
    // Split: partial release, partial refund (handled externally)
    await db.escrow.update({
      where: { id: escrowId },
      data: { state: 'RELEASED', holdReason: `Split: ${reason}` },
    });
  }

  // Apply penalty if specified
  if (penalizeUserId && penalizeUserType) {
    await db.penalty.create({
      data: {
        subjectType: penalizeUserType,
        type: 'DISPUTE_LOST',
        weight: 15,
        reason: reason || 'Lost dispute resolution',
        expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000), // 30 days
        workerId: penalizeUserType === 'WORKER' ? penalizeUserId : null,
        employerId: penalizeUserType === 'EMPLOYER' ? penalizeUserId : null,
        matchId: escrow.matchId,
      },
    });
  }

  // Log resolution
  await db.auditEvent.create({
    data: {
      actor: 'SYSTEM',
      entityType: 'Escrow',
      entityId: escrowId,
      eventType: 'DISPUTE_RESOLVED',
      payload: { resolution, reason, penalizeUserId } as any,
      matchId: escrow.matchId,
    },
  });

  return NextResponse.json({ success: true, resolution });
}
