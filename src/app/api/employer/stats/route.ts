// GET /api/employer/stats — Get employer statistics
// Requires authentication

import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';

export async function GET(req: NextRequest) {
  const userId = req.headers.get('x-user-id');
  if (!userId) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const employer = await db.employer.findUnique({
    where: { id: userId },
  });

  if (!employer) {
    return NextResponse.json({ error: 'Employer not found' }, { status: 404 });
  }

  // Calculate total paid from released escrows
  const totalPaid = await db.escrow.aggregate({
    where: {
      match: {
        employerId: userId,
      },
      state: 'RELEASED',
    },
    _sum: {
      amount: true,
    },
  });

  // Count active workers (workers with active or locked matches)
  const activeWorkers = await db.match.groupBy({
    by: ['workerId'],
    where: {
      employerId: userId,
      state: { in: ['LOCKED', 'ACTIVE'] },
    },
  });

  // Count shifts this month
  const startOfMonth = new Date();
  startOfMonth.setDate(1);
  startOfMonth.setHours(0, 0, 0, 0);

  const shiftsThisMonth = await db.job.count({
    where: {
      employerId: userId,
      createdAt: {
        gte: startOfMonth,
      },
    },
  });

  // Count pending applications (matches in OBSERVED or CANDIDATE state)
  const pendingApplications = await db.match.count({
    where: {
      employerId: userId,
      state: { in: ['CANDIDATE', 'OBSERVED'] },
    },
  });

  // Count total jobs
  const totalJobs = await db.job.count({
    where: {
      employerId: userId,
    },
  });

  // Count open jobs
  const openJobs = await db.job.count({
    where: {
      employerId: userId,
      state: 'OPEN',
    },
  });

  // Count completed matches
  const completedMatches = await db.match.count({
    where: {
      employerId: userId,
      state: 'SETTLED',
    },
  });

  // Monthly spending
  const monthlySpent = await db.escrow.aggregate({
    where: {
      match: {
        employerId: userId,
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

  return NextResponse.json({
    stats: {
      totalPaid: totalPaid._sum.amount || 0,
      activeWorkers: activeWorkers.length,
      shiftsThisMonth,
      pendingApplications,
      totalJobs,
      openJobs,
      completedMatches,
      monthlySpent: monthlySpent._sum.amount || 0,
      trustTier: employer.trustTier,
      billingStatus: employer.billingStatus,
    },
  });
}
