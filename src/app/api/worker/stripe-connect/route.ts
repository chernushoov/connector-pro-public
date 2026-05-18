// POST /api/worker/stripe-connect
// Initiate Stripe Connect onboarding for worker payouts

import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { createWorkerConnectAccount, isStripeConfigured } from '@/services/stripeService';

export async function POST(req: NextRequest) {
  const userId = req.headers.get('x-user-id');
  if (!userId) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  if (!isStripeConfigured()) {
    return NextResponse.json({ error: 'Payment system not configured' }, { status: 503 });
  }

  const worker = await db.worker.findUnique({ where: { id: userId } });
  if (!worker) {
    return NextResponse.json({ error: 'Worker not found' }, { status: 404 });
  }

  // Already onboarded
  if (worker.stripeAccountId && worker.stripeOnboarded) {
    return NextResponse.json({
      status: 'active',
      accountId: worker.stripeAccountId,
    });
  }

  // Create or refresh onboarding
  const result = await createWorkerConnectAccount(userId, undefined, worker.phone);

  if (!result.success || !result.accountId) {
    return NextResponse.json({ error: result.error || 'Failed to create account' }, { status: 500 });
  }

  // Save account ID
  await db.worker.update({
    where: { id: userId },
    data: { stripeAccountId: result.accountId },
  });

  return NextResponse.json({
    status: 'pending_onboarding',
    accountId: result.accountId,
    onboardingUrl: result.onboardingUrl,
  });
}
