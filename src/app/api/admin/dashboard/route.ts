// GET /api/admin/dashboard
// Admin dashboard stats

import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { verifyAdmin } from '@/lib/adminAuth';

export async function GET(req: NextRequest) {
  if (!verifyAdmin(req)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  const [
    totalWorkers,
    totalEmployers,
    totalJobs,
    activeMatches,
    disputes,
    pendingVerifications,
    recentPenalties,
    escrowStats,
  ] = await Promise.all([
    db.worker.count(),
    db.employer.count(),
    db.job.count(),
    db.match.count({ where: { state: { in: ['RESERVED', 'LOCKED', 'ACTIVE'] } } }),
    db.escrow.count({ where: { state: 'DISPUTED' } }),
    db.verification.count({ where: { state: 'PENDING' } }),
    db.penalty.count({ where: { createdAt: { gte: new Date(Date.now() - 24 * 60 * 60 * 1000) } } }),
    db.escrow.aggregate({
      _sum: { amount: true },
      where: { state: { in: ['FUNDED', 'HOLD'] } },
    }),
  ]);

  // Trust tier distribution
  const tierDistribution = await db.worker.groupBy({
    by: ['trustTier'],
    _count: true,
  });

  // Match state distribution
  const matchStates = await db.match.groupBy({
    by: ['state'],
    _count: true,
  });

  return NextResponse.json({
    overview: {
      totalWorkers,
      totalEmployers,
      totalJobs,
      activeMatches,
      openDisputes: disputes,
      pendingVerifications,
      recentPenalties24h: recentPenalties,
      escrowHeldAmount: escrowStats._sum.amount || 0,
    },
    tierDistribution: tierDistribution.map(t => ({ tier: t.trustTier, count: t._count })),
    matchStates: matchStates.map(m => ({ state: m.state, count: m._count })),
  });
}
