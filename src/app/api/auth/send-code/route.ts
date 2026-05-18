// POST /api/auth/send-code
// Send OTP to phone number via Twilio Verify (or dev fallback)

import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { sendVerificationCode, isTwilioConfigured } from '@/services/twilioService';
import { sendCodeSchema, validateBody } from '@/lib/validation';

const IS_DEMO =
  process.env.DEMO_MODE === '1' || process.env.NEXT_PUBLIC_DEMO_MODE === '1';

export async function POST(req: NextRequest) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
  }

  // Validate input
  const validation = validateBody(body, sendCodeSchema);
  if (!validation.success) {
    return NextResponse.json({ error: validation.error }, { status: 400 });
  }

  const { phone } = validation.data;

  // DEMO: skip DB + Twilio. Echo a fixed code so anyone can complete the flow.
  if (IS_DEMO) {
    return NextResponse.json({
      sessionId: `demo-${phone}-${Date.now()}`,
      provider: 'demo',
      devCode: '123456',
    });
  }

  // Rate limiting: max 3 codes per phone per 10 min
  const recentSessions = await db.authSession.count({
    where: {
      phone,
      createdAt: { gte: new Date(Date.now() - 10 * 60 * 1000) },
    },
  });

  if (recentSessions >= 3) {
    return NextResponse.json({ error: 'Too many attempts. Try again later.' }, { status: 429 });
  }

  // Send code via Twilio (or dev fallback)
  const result = await sendVerificationCode(phone);

  if (!result.success) {
    return NextResponse.json({ error: 'Failed to send verification code' }, { status: 500 });
  }

  // Store session for tracking (code only stored in dev mode)
  const session = await db.authSession.create({
    data: {
      phone,
      code: result.devCode || 'TWILIO_MANAGED',
      expiresAt: new Date(Date.now() + 10 * 60 * 1000), // 10 min
    },
  });

  return NextResponse.json({
    sessionId: session.id,
    provider: isTwilioConfigured() ? 'twilio' : 'dev',
    // Dev mode only: return code for testing
    ...(result.devCode && { devCode: result.devCode }),
  });
}
