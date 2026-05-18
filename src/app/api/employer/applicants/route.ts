// GET /api/employer/applicants — Get all applicants for employer's jobs
// Returns matches in CANDIDATE, OBSERVED states (pending approval)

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
  const filter = searchParams.get('filter'); // 'all' | 'pending' | 'approved'
  const jobId = searchParams.get('jobId'); // optional: filter by specific job
  const limit = Math.min(parseInt(searchParams.get('limit') || '50'), 100);
  const offset = parseInt(searchParams.get('offset') || '0');

  // Build state filter based on filter param
  let stateIn: MatchState[];

  switch (filter) {
    case 'pending':
      stateIn = [MatchState.CANDIDATE, MatchState.OBSERVED];
      break;
    case 'approved':
      stateIn = [MatchState.RESERVED, MatchState.LOCKED, MatchState.ACTIVE];
      break;
    default:
      // all - include all non-archived states
      stateIn = [
        MatchState.CANDIDATE,
        MatchState.OBSERVED,
        MatchState.RESERVED,
        MatchState.LOCKED,
        MatchState.ACTIVE,
      ];
  }

  // Build where clause
  const where: {
    employerId: string;
    state: { in: MatchState[] };
    jobId?: string;
  } = {
    employerId: userId,
    state: { in: stateIn },
  };

  if (jobId) {
    where.jobId = jobId;
  }

  // Get matches with worker and job details
  const matches = await db.match.findMany({
    where,
    include: {
      worker: true,
      job: true,
      escrow: true,
    },
    orderBy: [
      { createdAt: 'desc' },
    ],
    skip: offset,
    take: limit,
  });

  // Get total count
  const total = await db.match.count({ where });

  // Transform to frontend format
  const applications = matches.map((match) => ({
    id: match.id,
    shiftId: match.jobId,
    shift: {
      id: match.job.id,
      title: match.job.title,
      description: match.job.description || '',
      location: {
        latitude: match.job.locationLat,
        longitude: match.job.locationLng,
        address: match.job.address,
      },
      date: match.job.startAt.getTime(),
      startTime: match.job.startAt.toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit' }),
      endTime: match.job.endAt.toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit' }),
      baseRate: match.job.payRate,
      requirements: match.job.requirements,
      status: match.job.state,
    },
    workerId: match.workerId,
    worker: {
      id: match.worker.id,
      name: match.worker.name,
      phone: match.worker.phone,
      skills: match.worker.skills,
      city: match.worker.city,
      reliabilityScore: match.worker.reliabilityScore,
      trustTier: match.worker.trustTier,
    },
    status: mapMatchStateToStatus(match.state),
    appliedAt: match.createdAt.getTime(),
    agreedRate: match.job.payRate,
    escrow: match.escrow ? {
      state: match.escrow.state,
      amount: match.escrow.amount,
    } : null,
    createdAt: match.createdAt.getTime(),
  }));

  return NextResponse.json({
    applications,
    total,
    hasMore: offset + matches.length < total,
  });
}

function mapMatchStateToStatus(state: MatchState): string {
  switch (state) {
    case MatchState.CANDIDATE:
    case MatchState.OBSERVED:
      return 'applied';
    case MatchState.RESERVED:
      return 'reviewing';
    case MatchState.LOCKED:
      return 'approved';
    case MatchState.ACTIVE:
      return 'in_progress';
    case MatchState.VERIFIED:
    case MatchState.SETTLED:
      return 'completed';
    default:
      return 'applied';
  }
}
