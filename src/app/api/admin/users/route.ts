// GET /api/admin/users — List users with filters
// PATCH /api/admin/users — Suspend/unsuspend a user

import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { verifyAdmin } from '@/lib/adminAuth';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  if (!verifyAdmin(req)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  const url = new URL(req.url);
  const type = url.searchParams.get('type') || 'WORKER';
  const tier = url.searchParams.get('tier');
  const status = url.searchParams.get('status');
  const page = parseInt(url.searchParams.get('page') || '1');
  const limit = Math.min(parseInt(url.searchParams.get('limit') || '20'), 100);
  const skip = (page - 1) * limit;

  if (type === 'WORKER') {
    const where: any = {};
    if (tier) where.trustTier = tier;
    if (status) where.status = status;

    const [workers, total] = await Promise.all([
      db.worker.findMany({
        where,
        skip,
        take: limit,
        orderBy: { createdAt: 'desc' },
        include: {
          _count: { select: { matches: true, penalties: true } },
        },
      }),
      db.worker.count({ where }),
    ]);

    return NextResponse.json({
      users: workers.map(w => ({
        id: w.id,
        type: 'WORKER',
        phone: w.phone,
        name: w.name,
        city: w.city,
        status: w.status,
        trustTier: w.trustTier,
        reliabilityScore: w.reliabilityScore,
        latencyScore: w.latencyScore,
        silenceRatio: w.silenceRatio,
        matchCount: w._count.matches,
        penaltyCount: w._count.penalties,
        createdAt: w.createdAt,
      })),
      total,
      page,
      pages: Math.ceil(total / limit),
    });
  } else {
    const where: any = {};
    if (tier) where.trustTier = tier;
    if (status) where.billingStatus = status;

    const [employers, total] = await Promise.all([
      db.employer.findMany({
        where,
        skip,
        take: limit,
        orderBy: { createdAt: 'desc' },
        include: {
          _count: { select: { jobs: true, penalties: true } },
        },
      }),
      db.employer.count({ where }),
    ]);

    return NextResponse.json({
      users: employers.map(e => ({
        id: e.id,
        type: 'EMPLOYER',
        phone: e.phone,
        companyName: e.companyName,
        billingStatus: e.billingStatus,
        trustTier: e.trustTier,
        reliabilityScore: e.reliabilityScore,
        jobCount: e._count.jobs,
        penaltyCount: e._count.penalties,
        createdAt: e.createdAt,
      })),
      total,
      page,
      pages: Math.ceil(total / limit),
    });
  }
}

export async function PATCH(req: NextRequest) {
  if (!verifyAdmin(req)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  const { userId, userType, action, reason } = await req.json();

  if (!userId || !userType || !action) {
    return NextResponse.json({ error: 'userId, userType, and action required' }, { status: 400 });
  }

  if (userType === 'WORKER') {
    if (action === 'SUSPEND') {
      await db.worker.update({
        where: { id: userId },
        data: { status: 'SUSPENDED' },
      });
    } else if (action === 'UNSUSPEND') {
      await db.worker.update({
        where: { id: userId },
        data: { status: 'IDLE' },
      });
    } else if (action === 'RESET_TIER') {
      await db.worker.update({
        where: { id: userId },
        data: { trustTier: 'BRONZE', reliabilityScore: 50 },
      });
    }
  } else {
    if (action === 'SUSPEND') {
      await db.employer.update({
        where: { id: userId },
        data: { billingStatus: 'SUSPENDED' },
      });
    } else if (action === 'UNSUSPEND') {
      await db.employer.update({
        where: { id: userId },
        data: { billingStatus: 'ACTIVE' },
      });
    }
  }

  // Log admin action
  await db.auditEvent.create({
    data: {
      actor: 'SYSTEM',
      entityType: userType,
      entityId: userId,
      eventType: `ADMIN_${action}`,
      payload: { reason: reason || 'Admin action', adminAction: true } as any,
      workerId: userType === 'WORKER' ? userId : null,
      employerId: userType === 'EMPLOYER' ? userId : null,
    },
  });

  return NextResponse.json({ success: true, action });
}
