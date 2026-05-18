// POST /api/payments/webhook
// Stripe webhook handler for payment events

import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { getStripeInstance } from '@/services/stripeService';
import { processMatchEvent } from '@/lib/serverOrchestrator';

const endpointSecret = process.env.STRIPE_WEBHOOK_SECRET;

export async function POST(req: NextRequest) {
  const stripe = getStripeInstance();
  if (!stripe || !endpointSecret) {
    return NextResponse.json({ error: 'Webhook not configured' }, { status: 503 });
  }

  const body = await req.text();
  const sig = req.headers.get('stripe-signature');

  if (!sig) {
    return NextResponse.json({ error: 'Missing signature' }, { status: 400 });
  }

  let event;
  try {
    event = stripe.webhooks.constructEvent(body, sig, endpointSecret);
  } catch (err: any) {
    console.error('[Stripe Webhook] Signature verification failed:', err.message);
    return NextResponse.json({ error: 'Invalid signature' }, { status: 400 });
  }

  // Handle events
  switch (event.type) {
    case 'payment_intent.amount_capturable_updated': {
      // Funds are held (escrow funded)
      const pi = event.data.object;
      const matchId = pi.metadata?.matchId;

      if (matchId) {
        await db.escrow.updateMany({
          where: { matchId, stripePaymentIntentId: pi.id },
          data: { state: 'FUNDED', fundedAt: new Date() },
        });

        // Trigger FSM: escrow funded
        await processMatchEvent(matchId, {
          type: 'ESCROW_FUNDED',
          timestamp: Date.now(),
        });
      }
      break;
    }

    case 'payment_intent.succeeded': {
      // Funds captured (released to worker)
      const pi = event.data.object;
      const matchId = pi.metadata?.matchId;

      if (matchId) {
        await db.escrow.updateMany({
          where: { matchId, stripePaymentIntentId: pi.id },
          data: { state: 'RELEASED', releasedAt: new Date() },
        });
      }
      break;
    }

    case 'payment_intent.canceled': {
      // Hold canceled (refund)
      const pi = event.data.object;
      const matchId = pi.metadata?.matchId;

      if (matchId) {
        await db.escrow.updateMany({
          where: { matchId, stripePaymentIntentId: pi.id },
          data: { state: 'REFUNDED' },
        });
      }
      break;
    }

    case 'charge.refunded': {
      // Post-capture refund
      const charge = event.data.object;
      const pi = charge.payment_intent;

      if (pi && typeof pi === 'string') {
        await db.escrow.updateMany({
          where: { stripePaymentIntentId: pi },
          data: { state: 'REFUNDED' },
        });
      }
      break;
    }

    case 'account.updated': {
      // Worker's Connect account status changed
      const account = event.data.object;
      const workerId = account.metadata?.workerId;

      if (workerId && account.charges_enabled) {
        await db.worker.update({
          where: { id: workerId },
          data: { stripeAccountId: account.id, stripeOnboarded: true },
        });
      }
      break;
    }

    default:
      // Unhandled event type
      break;
  }

  return NextResponse.json({ received: true });
}
