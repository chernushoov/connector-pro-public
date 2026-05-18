// GET /api/worker/me — Get worker profile + active match + notifications

import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { updateWorkerSchema, validateBody } from '@/lib/validation';

const IS_DEMO =
  process.env.DEMO_MODE === '1' || process.env.NEXT_PUBLIC_DEMO_MODE === '1';

// DEMO: a self-contained stub so the dashboard renders without a database.
const demoWorker = {
  id: 'demo-worker-stub',
  name: 'Demo Worker',
  phone: '+972500000000',
  skills: ['handyman', 'mover'],
  city: 'Tel Aviv',
  status: 'AVAILABLE',
  rating: 4.8,
  completedJobs: 12,
  totalEarned: 4250,
  bio: 'This is a read-only demo profile. Connect a real database to enable live data.',
  hasCar: true,
  hasTools: true,
};

export async function GET(req: NextRequest) {
  // TODO: Extract from JWT token
  const userId = req.headers.get('x-user-id');
  if (!userId) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  if (IS_DEMO) {
    return NextResponse.json({
      worker: demoWorker,
      activeMatch: null,
      notifications: [],
      penalties: [],
    });
  }

  const worker = await db.worker.findUnique({
    where: { id: userId },
  });

  if (!worker) {
    return NextResponse.json({ error: 'Worker not found' }, { status: 404 });
  }

  // Get active match
  const activeMatch = await db.match.findFirst({
    where: {
      workerId: userId,
      state: { notIn: ['ARCHIVED', 'FAILED'] },
    },
    include: {
      job: true,
      escrow: true,
    },
    orderBy: { createdAt: 'desc' },
  });

  // Get unread notifications
  const notifications = await db.notification.findMany({
    where: {
      recipientId: userId,
      readAt: null,
    },
    orderBy: { createdAt: 'desc' },
    take: 20,
  });

  // Get active penalties
  const penalties = await db.penalty.findMany({
    where: {
      workerId: userId,
      expiresAt: { gt: new Date() },
    },
  });

  return NextResponse.json({
    worker: {
      id: worker.id,
      name: worker.name,
      phone: worker.phone,
      skills: worker.skills,
      city: worker.city,
      status: worker.status,
      trustTier: worker.trustTier,
      reliabilityScore: worker.reliabilityScore,
      stripeOnboarded: worker.stripeOnboarded || false,
      stripeAccountId: worker.stripeAccountId || null,
    },
    activeMatch: activeMatch ? {
      id: activeMatch.id,
      state: activeMatch.state,
      reservedUntil: activeMatch.reservedUntil?.getTime() || null,
      lockExpiresAt: activeMatch.lockExpiresAt?.getTime() || null,
      job: {
        title: activeMatch.job.title,
        address: activeMatch.job.address,
        startAt: activeMatch.job.startAt.getTime(),
        payRate: activeMatch.job.payRate,
      },
      escrow: activeMatch.escrow ? {
        state: activeMatch.escrow.state,
        amount: activeMatch.escrow.amount,
      } : null,
    } : null,
    notifications: notifications.map(n => ({
      id: n.id,
      tone: n.tone,
      message: n.message,
      createdAt: n.createdAt.getTime(),
    })),
    penaltyCount: penalties.length,
  });
}

// PATCH /api/worker/me — Update worker profile (name, skills, city only)
export async function PATCH(req: NextRequest) {
  const userId = req.headers.get('x-user-id');
  if (!userId) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
  }

  const validation = validateBody(body, updateWorkerSchema);
  if (!validation.success) {
    return NextResponse.json({ error: validation.error }, { status: 400 });
  }

  if (IS_DEMO) {
    return NextResponse.json({ ok: true, worker: { ...demoWorker, ...validation.data } });
  }

  const { name, skills, city } = validation.data;

  // Build update data object
  const updateData: { name?: string; skills?: string[]; city?: string } = {};
  if (name) updateData.name = name;
  if (skills) updateData.skills = skills;
  if (city) updateData.city = city;

  const updated = await db.worker.update({
    where: { id: userId },
    data: updateData,
  });

  return NextResponse.json({ ok: true, worker: { id: updated.id, name: updated.name } });
}
