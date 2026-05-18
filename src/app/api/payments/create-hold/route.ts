// POST /api/payments/create-hold
// Employer creates escrow hold for a job match

import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { createEscrowHold, createEmployerCustomer, isStripeConfigured } from '@/services/stripeService';
import { calculateEscrowAmount } from '@/services/escrowService';

export async function POST(req: NextRequest) {
  const userId = req.headers.get('x-user-id');
  if (!userId) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  if (!isStripeConfigured()) {
    return NextResponse.json({ error: 'Payment system not configured' }, { status: 503 });
  }

  const { matchId, paymentMethodId } = await req.json();

  if (!matchId) {
    return NextResponse.json({ error: 'matchId required' }, { status: 400 });
  }

  // Get match with job details
  const match = await db.match.findUnique({
    where: { id: matchId },
    include: { job: true },
  });

  if (!match || match.employerId !== userId) {
    return NextResponse.json({ error: 'Match not found' }, { status: 404 });
  }

  if (match.state !== 'LOCKED') {
    return NextResponse.json({ error: 'Match must be in LOCKED state for escrow' }, { status: 400 });
  }

  // Calculate escrow amount
  const durationHours = (match.job.endAt.getTime() - match.job.startAt.getTime()) / (1000 * 60 * 60);
  const { totalRequired } = calculateEscrowAmount(match.job.payRate, durationHours);

  // Ensure employer has a Stripe customer ID
  const employer = await db.employer.findUnique({ where: { id: userId } });
  if (!employer) {
    return NextResponse.json({ error: 'Employer not found' }, { status: 404 });
  }

  let stripeCustomerId = employer.stripeCustomerId;
  if (!stripeCustomerId) {
    const customerResult = await createEmployerCustomer(userId, employer.phone, employer.companyName || undefined);
    if (!customerResult.success || !customerResult.customerId) {
      return NextResponse.json({ error: 'Failed to create payment profile' }, { status: 500 });
    }
    stripeCustomerId = customerResult.customerId;
    await db.employer.update({
      where: { id: userId },
      data: { stripeCustomerId },
    });
  }

  // Create escrow hold via Stripe
  const result = await createEscrowHold(
    totalRequired,
    stripeCustomerId,
    match.job.id,
    matchId,
    paymentMethodId,
  );

  if (!result.success) {
    return NextResponse.json({ error: result.error || 'Failed to create hold' }, { status: 500 });
  }

  // Create escrow record in DB
  const escrow = await db.escrow.create({
    data: {
      jobId: match.job.id,
      matchId: matchId,
      amount: totalRequired,
      currency: 'ILS',
      state: paymentMethodId ? 'FUNDED' : 'NOT_FUNDED',
      stripePaymentIntentId: result.paymentIntentId!,
    },
  });

  return NextResponse.json({
    escrowId: escrow.id,
    amount: totalRequired,
    clientSecret: result.clientSecret,
    state: escrow.state,
  });
}
