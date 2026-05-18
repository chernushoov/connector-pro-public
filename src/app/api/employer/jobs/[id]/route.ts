// GET /api/employer/jobs/[id] — Get single job details
// PATCH /api/employer/jobs/[id] — Update job fields
// DELETE /api/employer/jobs/[id] — Delete/cancel a job

import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const userId = req.headers.get('x-user-id');
  if (!userId) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const { id } = await params;

  const job = await db.job.findFirst({
    where: {
      id,
      employerId: userId,
    },
    include: {
      matches: {
        include: {
          worker: {
            select: {
              id: true,
              name: true,
              phone: true,
              skills: true,
              city: true,
              reliabilityScore: true,
              trustTier: true,
            },
          },
        },
      },
      escrows: {
        select: {
          id: true,
          state: true,
          amount: true,
          fundedAt: true,
        },
      },
    },
  });

  if (!job) {
    return NextResponse.json({ error: 'Job not found' }, { status: 404 });
  }

  // Transform to frontend format
  const shift = {
    id: job.id,
    title: job.title,
    description: job.description || '',
    location: {
      latitude: job.locationLat,
      longitude: job.locationLng,
      address: job.address,
    },
    date: job.startAt.getTime(),
    startTime: job.startAt.toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit' }),
    endTime: job.endAt.toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit' }),
    baseRate: job.payRate,
    requirements: job.requirements,
    status: job.state.toLowerCase(),
    slots: 1, // TODO: Add slots field to Job model
    filled: job.matches.filter(m => ['LOCKED', 'ACTIVE', 'VERIFIED', 'SETTLED'].includes(m.state)).length,
    applicants: job.matches.length,
    hasEscrow: job.escrows.length > 0,
    escrow: job.escrows[0] ? {
      state: job.escrows[0].state,
      amount: job.escrows[0].amount,
    } : null,
    createdAt: job.createdAt.getTime(),
  };

  // Transform applications
  const applications = job.matches.map(match => ({
    id: match.id,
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
    agreedRate: job.payRate,
  }));

  return NextResponse.json({
    shift,
    applications,
  });
}

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const userId = req.headers.get('x-user-id');
  if (!userId) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const { id } = await params;

  const job = await db.job.findFirst({
    where: { id, employerId: userId },
    include: { matches: { select: { state: true } } },
  });

  if (!job) {
    return NextResponse.json({ error: 'Job not found' }, { status: 404 });
  }

  // Cannot update a job with active workers
  const hasActive = job.matches.some(m => ['LOCKED', 'ACTIVE'].includes(m.state));
  if (hasActive) {
    return NextResponse.json(
      { error: 'Cannot update job with active workers' },
      { status: 400 }
    );
  }

  const body = await req.json();
  const { title, description, startAt, endAt, payRate, address, requirements } = body;

  const updated = await db.job.update({
    where: { id },
    data: {
      ...(title !== undefined && { title }),
      ...(description !== undefined && { description }),
      ...(startAt !== undefined && { startAt: new Date(startAt) }),
      ...(endAt !== undefined && { endAt: new Date(endAt) }),
      ...(payRate !== undefined && { payRate }),
      ...(address !== undefined && { address }),
      ...(requirements !== undefined && { requirements }),
    },
  });

  return NextResponse.json({ job: { id: updated.id, title: updated.title, state: updated.state } });
}

export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const userId = req.headers.get('x-user-id');
  if (!userId) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const { id } = await params;

  const job = await db.job.findFirst({
    where: {
      id,
      employerId: userId,
    },
    include: {
      matches: true,
    },
  });

  if (!job) {
    return NextResponse.json({ error: 'Job not found' }, { status: 404 });
  }

  // Don't allow deletion if there are active matches
  const activeMatches = job.matches.filter(m =>
    ['LOCKED', 'ACTIVE'].includes(m.state)
  );

  if (activeMatches.length > 0) {
    return NextResponse.json(
      { error: 'Cannot delete job with active workers' },
      { status: 400 }
    );
  }

  // Archive all matches
  await db.match.updateMany({
    where: { jobId: id },
    data: { state: 'ARCHIVED' },
  });

  // Close the job
  await db.job.update({
    where: { id },
    data: { state: 'CLOSED' },
  });

  return NextResponse.json({ success: true });
}

function mapMatchStateToStatus(state: string): string {
  switch (state) {
    case 'CANDIDATE':
    case 'OBSERVED':
      return 'applied';
    case 'RESERVED':
      return 'reviewing';
    case 'LOCKED':
      return 'approved';
    case 'ACTIVE':
      return 'in_progress';
    case 'VERIFIED':
    case 'SETTLED':
      return 'completed';
    default:
      return 'applied';
  }
}
