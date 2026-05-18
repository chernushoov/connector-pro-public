// POST /api/payments/refund
// Cancel escrow hold and refund employer (for disputes/cancellations)

import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { refundEscrow, isStripeConfigured } from '@/services/stripeService';
import { refundSchema, validateBody } from '@/lib/validation';

export async function POST(req: NextRequest) {
  const userId = req.headers.get('x-user-id');
  const userType = req.headers.get('x-user-type');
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

  const validation = validateBody(body, refundSchema);
  if (!validation.success) {
    return NextResponse.json({ error: validation.error }, { status: 400 });
  }

  const { matchId, reason } = validation.data;

  // Get match with escrow
  const match = await db.match.findUnique({
    where: { id: matchId },
    include: {
      escrow: true,
    },
  });

  if (!match) {
    return NextResponse.json({ error: 'Match not found' }, { status: 404 });
  }

  // Only employer or admin can request refund
  const isAdmin = userType === 'ADMIN';
  const isEmployer = match.employerId === userId;

  if (!isAdmin && !isEmployer) {
    return NextResponse.json({ error: 'Only employer or admin can request refund' }, { status: 403 });
  }

  // Get funded or held escrow
  const escrow = match.escrow;
  if (!escrow || !escrow.stripePaymentIntentId) {
    return NextResponse.json({ error: 'No escrow found' }, { status: 400 });
  }

  if (escrow.state !== 'FUNDED' && escrow.state !== 'HOLD') {
    return NextResponse.json({ error: 'Escrow is not in refundable state' }, { status: 400 });
  }

  // Determine refund reason
  const refundReason = reason === 'duplicate' ? 'duplicate'
    : reason === 'fraudulent' ? 'fraudulent'
    : 'requested_by_customer';

  // Process refund via Stripe
  const result = await refundEscrow(
    escrow.stripePaymentIntentId,
    refundReason,
  );

  if (!result.success) {
    return NextResponse.json({ error: result.error || 'Failed to process refund' }, { status: 500 });
  }

  // Update escrow state
  await db.escrow.update({
    where: { id: escrow.id },
    data: { state: 'REFUNDED' },
  });

  // Update match state if canceling before job started
  if (match.state === 'LOCKED' || match.state === 'CANDIDATE') {
    await db.match.update({
      where: { id: matchId },
      data: { state: 'ARCHIVED' },
    });
  }

  return NextResponse.json({
    success: true,
    refundId: result.refundId,
    amount: escrow.amount,
    reason: refundReason,
  });
}
