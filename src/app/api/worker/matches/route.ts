// GET /api/worker/matches — Get worker's matches (tasks)
// Returns active, upcoming, and past matches

import { NextRequest, NextResponse } from 'next/server';
import { MatchState } from '@prisma/client';
import { db } from '@/lib/db';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const userId = req.headers.get('x-user-id');
  if (!userId) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const { searchParams } = new URL(req.url);
  const status = searchParams.get('status'); // 'active' | 'upcoming' | 'completed' | 'all'
  const limit = Math.min(parseInt(searchParams.get('limit') || '20'), 100);
  const offset = parseInt(searchParams.get('offset') || '0');

  // Build filter based on status
  let stateFilter: { in?: MatchState[]; notIn?: MatchState[] } | undefined;

  switch (status) {
    case 'active':
      stateFilter = { in: [MatchState.ACTIVE, MatchState.LOCKED] };
      break;
    case 'upcoming':
      stateFilter = { in: [MatchState.CANDIDATE, MatchState.OBSERVED, MatchState.RESERVED] };
      break;
    case 'completed':
      stateFilter = { in: [MatchState.SETTLED, MatchState.VERIFIED] };
      break;
    case 'all':
    default:
      stateFilter = { notIn: [MatchState.ARCHIVED, MatchState.FAILED] };
  }

  // Get matches with job and escrow details
  const matches = await db.match.findMany({
    where: {
      workerId: userId,
      state: stateFilter,
    },
    include: {
      job: {
        include: {
          employer: {
            select: {
              id: true,
              companyName: true,
              trustTier: true,
            },
          },
        },
      },
      escrow: true,
    },
    orderBy: [
      { job: { startAt: 'asc' } },
      { createdAt: 'desc' },
    ],
    skip: offset,
    take: limit,
  });

  // Get total count
  const total = await db.match.count({
    where: {
      workerId: userId,
      state: stateFilter,
    },
  });

  // Transform to frontend format
  const tasks = matches.map((match) => ({
    id: match.id,
    state: match.state,
    reservedUntil: match.reservedUntil?.getTime() || null,
    lockExpiresAt: match.lockExpiresAt?.getTime() || null,
    settledAt: match.settledAt?.getTime() || null,
    createdAt: match.createdAt.getTime(),
    job: {
      id: match.job.id,
      title: match.job.title,
      description: match.job.description,
      address: match.job.address,
      startAt: match.job.startAt.getTime(),
      endAt: match.job.endAt.getTime(),
      payRate: match.job.payRate,
      requirements: match.job.requirements,
    },
    employer: {
      id: match.job.employer.id,
      companyName: match.job.employer.companyName || 'Company',
      trustTier: match.job.employer.trustTier,
    },
    escrow: match.escrow
      ? {
          state: match.escrow.state,
          amount: match.escrow.amount,
          fundedAt: match.escrow.fundedAt?.getTime() || null,
        }
      : null,
  }));

  return NextResponse.json({
    tasks,
    total,
    hasMore: offset + matches.length < total,
  });
}
