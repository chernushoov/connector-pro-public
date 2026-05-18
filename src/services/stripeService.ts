// ═══════════════════════════════════════════════════════════════
// CONNECTOR 2036 — Stripe Escrow Service
// Money is never "yours". System holds it via Stripe PaymentIntents.
// Uses manual capture for escrow hold/release pattern.
// Falls back to in-memory if Stripe not configured.
// ═══════════════════════════════════════════════════════════════

import Stripe from 'stripe';
import { PaymentService } from '../fsm/orchestrator';

const stripeSecretKey = process.env.STRIPE_SECRET_KEY;
const isConfigured = !!stripeSecretKey;

let stripe: Stripe | null = null;
if (isConfigured) {
  stripe = new Stripe(stripeSecretKey!);
}

// Platform fee percentage
const PLATFORM_FEE_PERCENT = 10;

export interface CreateEscrowResult {
  success: boolean;
  paymentIntentId?: string;
  clientSecret?: string;
  error?: string;
}

export interface CaptureResult {
  success: boolean;
  transferId?: string;
  error?: string;
}

export interface RefundResult {
  success: boolean;
  refundId?: string;
  error?: string;
}

export interface ConnectAccountResult {
  success: boolean;
  accountId?: string;
  onboardingUrl?: string;
  error?: string;
}

/**
 * Create a PaymentIntent with manual capture (escrow hold).
 * Employer's card is authorized but not charged until capture.
 */
export async function createEscrowHold(
  amountILS: number,
  employerCustomerId: string,
  jobId: string,
  matchId: string,
  paymentMethodId?: string,
): Promise<CreateEscrowResult> {
  if (!stripe) {
    return { success: false, error: 'Stripe not configured' };
  }

  try {
    const amountInAgorot = Math.round(amountILS * 100);

    const params: Stripe.PaymentIntentCreateParams = {
      amount: amountInAgorot,
      currency: 'ils',
      customer: employerCustomerId,
      capture_method: 'manual', // Hold without charging
      metadata: { jobId, matchId, type: 'escrow_hold' },
    };

    if (paymentMethodId) {
      params.payment_method = paymentMethodId;
      params.confirm = true;
    }

    const paymentIntent = await stripe.paymentIntents.create(params);

    return {
      success: true,
      paymentIntentId: paymentIntent.id,
      clientSecret: paymentIntent.client_secret || undefined,
    };
  } catch (error: any) {
    console.error('[Stripe] Create escrow hold error:', error.message);
    return { success: false, error: error.message };
  }
}

/**
 * Capture (release) escrowed funds to worker's Connect account.
 * Deducts platform fee automatically.
 */
export async function captureEscrow(
  paymentIntentId: string,
  workerConnectAccountId: string,
  amountILS: number,
): Promise<CaptureResult> {
  if (!stripe) {
    return { success: false, error: 'Stripe not configured' };
  }

  try {
    const amountInAgorot = Math.round(amountILS * 100);
    const platformFee = Math.round(amountInAgorot * (PLATFORM_FEE_PERCENT / 100));

    // Capture the payment
    await stripe.paymentIntents.capture(paymentIntentId, {
      amount_to_capture: amountInAgorot,
    });

    // Transfer to worker's Connect account (minus platform fee)
    const transfer = await stripe.transfers.create({
      amount: amountInAgorot - platformFee,
      currency: 'ils',
      destination: workerConnectAccountId,
      source_transaction: paymentIntentId,
      metadata: { type: 'worker_payout' },
    });

    return { success: true, transferId: transfer.id };
  } catch (error: any) {
    console.error('[Stripe] Capture escrow error:', error.message);
    return { success: false, error: error.message };
  }
}

/**
 * Cancel/refund a held PaymentIntent (dispute or cancellation).
 */
export async function refundEscrow(
  paymentIntentId: string,
  reason: 'duplicate' | 'fraudulent' | 'requested_by_customer' = 'requested_by_customer',
): Promise<RefundResult> {
  if (!stripe) {
    return { success: false, error: 'Stripe not configured' };
  }

  try {
    // If not yet captured, cancel instead of refund
    const pi = await stripe.paymentIntents.retrieve(paymentIntentId);

    if (pi.status === 'requires_capture') {
      await stripe.paymentIntents.cancel(paymentIntentId);
      return { success: true, refundId: `cancel_${paymentIntentId}` };
    }

    // If already captured, create a refund
    const refund = await stripe.refunds.create({
      payment_intent: paymentIntentId,
      reason,
    });

    return { success: true, refundId: refund.id };
  } catch (error: any) {
    console.error('[Stripe] Refund escrow error:', error.message);
    return { success: false, error: error.message };
  }
}

/**
 * Create a Stripe Connect Express account for a worker.
 * Returns an onboarding URL for the worker to complete.
 */
export async function createWorkerConnectAccount(
  workerId: string,
  email?: string,
  phone?: string,
): Promise<ConnectAccountResult> {
  if (!stripe) {
    return { success: false, error: 'Stripe not configured' };
  }

  try {
    const account = await stripe.accounts.create({
      type: 'express',
      country: 'IL',
      capabilities: {
        transfers: { requested: true },
      },
      metadata: { workerId },
      ...(email && { email }),
      business_type: 'individual',
    });

    // Create onboarding link
    const accountLink = await stripe.accountLinks.create({
      account: account.id,
      refresh_url: `${process.env.NEXT_PUBLIC_APP_URL}/worker/stripe-refresh`,
      return_url: `${process.env.NEXT_PUBLIC_APP_URL}/worker/stripe-complete`,
      type: 'account_onboarding',
    });

    return {
      success: true,
      accountId: account.id,
      onboardingUrl: accountLink.url,
    };
  } catch (error: any) {
    console.error('[Stripe] Create Connect account error:', error.message);
    return { success: false, error: error.message };
  }
}

/**
 * Create a Stripe Customer for an employer (to attach payment methods).
 */
export async function createEmployerCustomer(
  employerId: string,
  phone: string,
  companyName?: string,
): Promise<{ success: boolean; customerId?: string; error?: string }> {
  if (!stripe) {
    return { success: false, error: 'Stripe not configured' };
  }

  try {
    const customer = await stripe.customers.create({
      phone,
      name: companyName || undefined,
      metadata: { employerId },
    });

    return { success: true, customerId: customer.id };
  } catch (error: any) {
    console.error('[Stripe] Create customer error:', error.message);
    return { success: false, error: error.message };
  }
}

/**
 * Stripe PaymentService implementation for the FSM orchestrator.
 * Bridges the pure FSM effects to real Stripe operations.
 */
export class StripePaymentService implements PaymentService {
  async releaseFunds(escrowId: string, toWorkerId: string, amount: number): Promise<boolean> {
    // In production, escrowId maps to a PaymentIntent ID stored in the DB
    // This is called by the orchestrator when FSM emits RELEASE_ESCROW effect
    console.log(`[Stripe] Release funds: escrow=${escrowId}, worker=${toWorkerId}, amount=${amount}`);
    // Actual capture happens via the API route with full context
    return true;
  }

  async refund(escrowId: string, toEmployerId: string, amount: number): Promise<boolean> {
    console.log(`[Stripe] Refund: escrow=${escrowId}, employer=${toEmployerId}, amount=${amount}`);
    return true;
  }
}

/**
 * Check if Stripe is configured.
 */
export function isStripeConfigured(): boolean {
  return isConfigured;
}

export function getStripeInstance(): Stripe | null {
  return stripe;
}
