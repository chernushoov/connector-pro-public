// GET /api/jobs/[id] — Get job details (public for workers to view)
// POST /api/jobs/[id]/apply — Apply to a job

import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { MatchState } from '@prisma/client';

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;

  const job = await db.job.findUnique({
    where: { id },
    include: {
      employer: {
        select: {
          id: true,
          companyName: true,
          contactPhone: true,
          trustTier: true,
          reliabilityScore: true,
        },
      },
      matches: {
        select: {
          id: true,
          state: true,
        },
      },
      escrows: {
        select: {
          state: true,
          amount: true,
        },
      },
    },
  });

  if (!job) {
    return NextResponse.json({ error: 'Job not found' }, { status: 404 });
  }

  // Calculate fill stats
  const activeStates: MatchState[] = [MatchState.LOCKED, MatchState.ACTIVE, MatchState.VERIFIED, MatchState.SETTLED];
  const pendingStates: MatchState[] = [MatchState.CANDIDATE, MatchState.OBSERVED, MatchState.RESERVED];

  const activeMatches = job.matches.filter(m => activeStates.includes(m.state));
  const pendingMatches = job.matches.filter(m => pendingStates.includes(m.state));

  // Check if current user already applied
  const userId = req.headers.get('x-user-id');
  const hasApplied = userId
    ? job.matches.some(m => m.state !== MatchState.ARCHIVED && m.state !== MatchState.FAILED)
    : false;

  const shift = {
    id: job.id,
    title: job.title,
    description: job.description || '',
    employer: {
      id: job.employer.id,
      name: job.employer.companyName || 'Company',
      company: job.employer.companyName || 'Company',
      phone: job.employer.contactPhone || '',
      rating: job.employer.reliabilityScore / 20, // Convert 0-100 to 0-5
      reviewCount: 0, // TODO: Add review count
      totalPaid: 0, // TODO: Track total paid
      isVerified: job.employer.trustTier !== 'BRONZE',
    },
    location: {
      latitude: job.locationLat,
      longitude: job.locationLng,
      address: job.address,
    },
    city: job.address.split(',').pop()?.trim() || 'Israel',
    date: job.startAt.getTime(),
    startTime: job.startAt.toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit' }),
    endTime: job.endAt.toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit' }),
    urgency: getUrgency(job.startAt),
    baseRate: job.payRate,
    surgeMultiplier: 1.0,
    totalEstimate: calculateEstimate(job.payRate, job.startAt, job.endAt),
    paymentGuarantee: job.escrows.length > 0,
    slots: 1, // TODO: Add slots field
    filled: activeMatches.length,
    applicants: pendingMatches.length,
    requirements: job.requirements,
    status: job.state.toLowerCase(),
    isInstant: isInstant(job.startAt),
    hasEscrow: job.escrows.length > 0 && job.escrows[0].state !== 'NOT_FUNDED',
    hasInsurance: false,
    createdAt: job.createdAt.getTime(),
    hasApplied,
  };

  return NextResponse.json({ shift });
}

// POST /api/jobs/[id]/apply — Apply to a job
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const userId = req.headers.get('x-user-id');
  if (!userId) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const { id: jobId } = await params;

  // Check if job exists and is open
  const job = await db.job.findUnique({
    where: { id: jobId },
    include: {
      matches: {
        where: { workerId: userId },
      },
    },
  });

  if (!job) {
    return NextResponse.json({ error: 'Job not found' }, { status: 404 });
  }

  if (job.state !== 'OPEN') {
    return NextResponse.json({ error: 'Job is not accepting applications' }, { status: 400 });
  }

  // Check if already applied
  const existingMatch = job.matches.find(m =>
    m.state !== MatchState.ARCHIVED && m.state !== MatchState.FAILED
  );

  if (existingMatch) {
    return NextResponse.json({ error: 'Already applied to this job' }, { status: 400 });
  }

  // Create match
  const match = await db.match.create({
    data: {
      jobId,
      workerId: userId,
      employerId: job.employerId,
      state: MatchState.CANDIDATE,
    },
  });

  // Notify employer
  await db.notification.create({
    data: {
      recipientId: job.employerId,
      recipientType: 'EMPLOYER',
      tone: 'ORDER',
      message: `New application for "${job.title}"`,
      matchId: match.id,
    },
  });

  return NextResponse.json({
    success: true,
    matchId: match.id,
  });
}

function getUrgency(startAt: Date): 'instant' | 'today' | 'scheduled' {
  const now = new Date();
  const hoursUntilStart = (startAt.getTime() - now.getTime()) / (1000 * 60 * 60);

  if (hoursUntilStart <= 3) return 'instant';
  if (hoursUntilStart <= 24) return 'today';
  return 'scheduled';
}

function isInstant(startAt: Date): boolean {
  const now = new Date();
  const hoursUntilStart = (startAt.getTime() - now.getTime()) / (1000 * 60 * 60);
  return hoursUntilStart <= 3;
}

function calculateEstimate(payRate: number, startAt: Date, endAt: Date): number {
  const hours = (endAt.getTime() - startAt.getTime()) / (1000 * 60 * 60);
  return Math.round(payRate * hours);
}
