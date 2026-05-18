// POST /api/payments/capture
// Release escrowed funds to worker after job completion

import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { captureEscrow, isStripeConfigured } from '@/services/stripeService';
import { captureSchema, validateBody } from '@/lib/validation';

export async function POST(req: NextRequest) {
  const userId = req.headers.get('x-user-id');
  if (!userId) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  if (!isStripeConfigured()) {
    return NextResponse.json({ error: 'Payment system not configured' }, { status: 503 });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
  }

  const validation = validateBody(body, captureSchema);
  if (!validation.success) {
    return NextResponse.json({ error: validation.error }, { status: 400 });
  }

  const { matchId } = validation.data;

  // Get match with escrow and worker
  const match = await db.match.findUnique({
    where: { id: matchId },
    include: {
      escrow: true,
      worker: true,
    },
  });

  if (!match) {
    return NextResponse.json({ error: 'Match not found' }, { status: 404 });
  }

  // Only employer can release funds
  if (match.employerId !== userId) {
    return NextResponse.json({ error: 'Only employer can release funds' }, { status: 403 });
  }

  // Match must be completed (ACTIVE with work done)
  if (match.state !== 'ACTIVE') {
    return NextResponse.json({ error: 'Match must be in ACTIVE state to release funds' }, { status: 400 });
  }

  // Check worker has Stripe Connect account
  if (!match.worker.stripeAccountId || !match.worker.stripeOnboarded) {
    return NextResponse.json({ error: 'Worker has not completed payment setup' }, { status: 400 });
  }

  // Get funded escrow
  const escrow = match.escrow;
  if (!escrow || escrow.state !== 'FUNDED' || !escrow.stripePaymentIntentId) {
    return NextResponse.json({ error: 'No funded escrow found' }, { status: 400 });
  }

  // Capture and transfer to worker
  const result = await captureEscrow(
    escrow.stripePaymentIntentId,
    match.worker.stripeAccountId,
    escrow.amount,
  );

  if (!result.success) {
    return NextResponse.json({ error: result.error || 'Failed to capture funds' }, { status: 500 });
  }

  // Update escrow state
  await db.escrow.update({
    where: { id: escrow.id },
    data: {
      state: 'RELEASED',
      releasedAt: new Date(),
    },
  });

  // Update match to SETTLED
  await db.match.update({
    where: { id: matchId },
    data: {
      state: 'SETTLED',
      settledAt: new Date(),
    },
  });

  return NextResponse.json({
    success: true,
    transferId: result.transferId,
    amount: escrow.amount,
    workerId: match.workerId,
  });
}
