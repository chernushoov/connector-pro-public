// GET /api/admin/matches — List matches with filters
// PATCH /api/admin/matches — Force state transition (admin override)

import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { verifyAdmin } from '@/lib/adminAuth';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  if (!verifyAdmin(req)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  const url = new URL(req.url);
  const state = url.searchParams.get('state');
  const workerId = url.searchParams.get('workerId');
  const employerId = url.searchParams.get('employerId');
  const page = parseInt(url.searchParams.get('page') || '1');
  const limit = Math.min(parseInt(url.searchParams.get('limit') || '20'), 100);
  const skip = (page - 1) * limit;

  const where: any = {};
  if (state) where.state = state;
  if (workerId) where.workerId = workerId;
  if (employerId) where.employerId = employerId;

  const [matches, total] = await Promise.all([
    db.match.findMany({
      where,
      skip,
      take: limit,
      orderBy: { updatedAt: 'desc' },
      include: {
        worker: { select: { id: true, name: true, phone: true, trustTier: true } },
        employer: { select: { id: true, companyName: true, phone: true } },
        job: { select: { id: true, title: true, startAt: true, endAt: true, payRate: true } },
        escrow: { select: { id: true, state: true, amount: true } },
      },
    }),
    db.match.count({ where }),
  ]);

  return NextResponse.json({
    matches: matches.map(m => ({
      id: m.id,
      state: m.state,
      worker: m.worker,
      employer: m.employer,
      job: m.job,
      escrow: m.escrow,
      reservedUntil: m.reservedUntil,
      lockExpiresAt: m.lockExpiresAt,
      createdAt: m.createdAt,
      updatedAt: m.updatedAt,
    })),
    total,
    page,
    pages: Math.ceil(total / limit),
  });
}

export async function PATCH(req: NextRequest) {
  if (!verifyAdmin(req)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  const { matchId, action, reason } = await req.json();

  if (!matchId || !action) {
    return NextResponse.json({ error: 'matchId and action required' }, { status: 400 });
  }

  const match = await db.match.findUnique({ where: { id: matchId } });
  if (!match) {
    return NextResponse.json({ error: 'Match not found' }, { status: 404 });
  }

  let newState: string | null = null;

  switch (action) {
    case 'FORCE_ARCHIVE':
      newState = 'ARCHIVED';
      break;
    case 'FORCE_FAIL':
      newState = 'FAILED';
      break;
    case 'FORCE_SETTLE':
      newState = 'SETTLED';
      break;
    case 'RESET_TO_CANDIDATE':
      newState = 'CANDIDATE';
      break;
    default:
      return NextResponse.json({ error: 'Unknown action' }, { status: 400 });
  }

  await db.match.update({
    where: { id: matchId },
    data: { state: newState as any },
  });

  // Cancel any active timers for this match
  await db.systemTimer.updateMany({
    where: { matchId, fired: false },
    data: { fired: true },
  });

  // Log admin override
  await db.auditEvent.create({
    data: {
      actor: 'SYSTEM',
      entityType: 'Match',
      entityId: matchId,
      eventType: `ADMIN_FORCE_${action}`,
      payload: { reason: reason || 'Admin override', previousState: match.state } as any,
      matchId,
    },
  });

  return NextResponse.json({ success: true, matchId, newState, previousState: match.state });
}
