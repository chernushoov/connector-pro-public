// POST /api/employer/jobs — Create a new job
// GET /api/employer/jobs — List employer's jobs

import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { processMatchEvent } from '@/lib/serverOrchestrator';

export async function POST(req: NextRequest) {
  const userId = req.headers.get('x-user-id');
  if (!userId) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const employer = await db.employer.findUnique({ where: { id: userId } });
  if (!employer) {
    return NextResponse.json({ error: 'Employer not found' }, { status: 404 });
  }

  const body = await req.json();
  const { title, description, locationLat, locationLng, address, startAt, endAt, payRate, requirements } = body;

  if (!title || !locationLat || !startAt || !endAt || !payRate) {
    return NextResponse.json({ error: 'Missing required fields' }, { status: 400 });
  }

  // Create job
  const job = await db.job.create({
    data: {
      title,
      description: description || null,
      locationLat,
      locationLng,
      address: address || '',
      startAt: new Date(startAt),
      endAt: new Date(endAt),
      payRate,
      requirements: requirements || [],
      state: 'OPEN', // Skip DRAFT for MVP — publish immediately
      employerId: userId,
    },
  });

  // Auto-match: Find eligible workers and create CANDIDATE matches
  const eligibleWorkers = await db.worker.findMany({
    where: {
      status: 'IDLE',
      trustTier: { in: ['SILVER', 'GOLD', 'PLATINUM'] },
      reliabilityScore: { gte: 60 },
      // TODO: Add location-based filtering
      // TODO: Add skills matching
    },
    take: 10, // Limit candidates per job
    orderBy: { reliabilityScore: 'desc' },
  });

  // Create matches for eligible workers
  const matches = await Promise.all(
    eligibleWorkers.map(worker =>
      db.match.create({
        data: {
          jobId: job.id,
          workerId: worker.id,
          employerId: userId,
          state: 'CANDIDATE',
        },
      })
    )
  );

  // Trigger system evaluation for each match
  for (const match of matches) {
    await processMatchEvent(match.id, {
      type: 'SYSTEM_SCORE_PASS',
      timestamp: Date.now(),
    });
  }

  return NextResponse.json({
    job: { id: job.id, title: job.title, state: job.state },
    matchesCreated: matches.length,
  });
}

export async function GET(req: NextRequest) {
  const userId = req.headers.get('x-user-id');
  if (!userId) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const jobs = await db.job.findMany({
    where: { employerId: userId },
    include: {
      matches: {
        select: { id: true, state: true, workerId: true },
      },
      escrows: {
        select: { id: true, state: true, amount: true },
      },
    },
    orderBy: { createdAt: 'desc' },
  });

  return NextResponse.json({
    jobs: jobs.map(j => ({
      id: j.id,
      title: j.title,
      state: j.state,
      startAt: j.startAt.getTime(),
      endAt: j.endAt.getTime(),
      payRate: j.payRate,
      address: j.address,
      matchCount: j.matches.length,
      activeMatches: j.matches.filter(m => !['ARCHIVED', 'FAILED'].includes(m.state)).length,
      escrow: j.escrows[0] ? { state: j.escrows[0].state, amount: j.escrows[0].amount } : null,
    })),
  });
}
