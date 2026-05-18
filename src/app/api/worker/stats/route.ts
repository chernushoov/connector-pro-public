// GET /api/worker/stats — Get worker statistics
// Requires authentication

import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';

export async function GET(req: NextRequest) {
  const userId = req.headers.get('x-user-id');
  if (!userId) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const worker = await db.worker.findUnique({
    where: { id: userId },
  });

  if (!worker) {
    return NextResponse.json({ error: 'Worker not found' }, { status: 404 });
  }

  // Count completed matches (SETTLED state)
  const completedCount = await db.match.count({
    where: {
      workerId: userId,
      state: 'SETTLED',
    },
  });

  // Count upcoming matches (LOCKED or ACTIVE)
  const upcomingCount = await db.match.count({
    where: {
      workerId: userId,
      state: { in: ['LOCKED', 'ACTIVE'] },
    },
  });

  // Calculate total earnings from settled escrows
  const earnings = await db.escrow.aggregate({
    where: {
      match: {
        workerId: userId,
        state: 'SETTLED',
      },
      state: 'RELEASED',
    },
    _sum: {
      amount: true,
    },
  });

  // Get current month stats
  const startOfMonth = new Date();
  startOfMonth.setDate(1);
  startOfMonth.setHours(0, 0, 0, 0);

  const monthlyEarnings = await db.escrow.aggregate({
    where: {
      match: {
        workerId: userId,
        state: 'SETTLED',
      },
      state: 'RELEASED',
      releasedAt: {
        gte: startOfMonth,
      },
    },
    _sum: {
      amount: true,
    },
  });

  const monthlyCompleted = await db.match.count({
    where: {
      workerId: userId,
      state: 'SETTLED',
      settledAt: {
        gte: startOfMonth,
      },
    },
  });

  // Get rating from reliability score (convert to 1-5 scale)
  const rating = Math.min(5, Math.max(1, 3 + (worker.reliabilityScore - 50) / 25));

  // Count penalties
  const activePenalties = await db.penalty.count({
    where: {
      workerId: userId,
      expiresAt: { gt: new Date() },
    },
  });

  return NextResponse.json({
    stats: {
      totalEarned: earnings._sum.amount || 0,
      completedShifts: completedCount,
      upcomingShifts: upcomingCount,
      monthlyEarned: monthlyEarnings._sum.amount || 0,
      monthlyCompleted,
      rating: Math.round(rating * 10) / 10,
      trustTier: worker.trustTier,
      activePenalties,
      reliabilityScore: worker.reliabilityScore,
    },
  });
}
