// POST /api/auth/verify
// Verify OTP code via Twilio Verify (or dev fallback), return user info + JWT

import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { SignJWT } from 'jose';
import { checkVerificationCode, isTwilioConfigured } from '@/services/twilioService';
import { verifyCodeSchema, validateBody } from '@/lib/validation';

const JWT_SECRET = new TextEncoder().encode(process.env.JWT_SECRET || '');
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
  const validation = validateBody(body, verifyCodeSchema);
  if (!validation.success) {
    return NextResponse.json({ error: validation.error }, { status: 400 });
  }

  const { sessionId, code, userType } = validation.data;

  // DEMO: accept any demo session + the fixed code, mint a JWT without DB.
  if (IS_DEMO && sessionId.startsWith('demo-')) {
    if (code !== '123456') {
      return NextResponse.json({ error: 'Invalid code' }, { status: 401 });
    }
    const phone = sessionId.split('-')[1] ?? 'demo';
    const resolvedType = userType || 'WORKER';
    const userId = `demo-${resolvedType.toLowerCase()}-${phone}`;
    const token = await new SignJWT({ userId, userType: resolvedType })
      .setProtectedHeader({ alg: 'HS256' })
      .setIssuedAt()
      .setExpirationTime('30d')
      .sign(JWT_SECRET);
    return NextResponse.json({
      token,
      userId,
      userType: resolvedType,
      isNewUser: true,
    });
  }

  // Find session
  const session = await db.authSession.findUnique({
    where: { id: sessionId },
  });

  if (!session || session.verified || session.expiresAt < new Date()) {
    return NextResponse.json({ error: 'Session expired or invalid' }, { status: 401 });
  }

  // Verify code: Twilio in production, local check in dev
  let codeValid = false;

  if (isTwilioConfigured()) {
    const result = await checkVerificationCode(session.phone, code);
    if (!result.success) {
      return NextResponse.json({ error: 'Verification service error' }, { status: 500 });
    }
    codeValid = result.valid;
  } else {
    // Dev mode: check against stored code
    codeValid = session.code === code;
  }

  if (!codeValid) {
    return NextResponse.json({ error: 'Invalid code' }, { status: 401 });
  }

  // Mark session verified
  await db.authSession.update({
    where: { id: sessionId },
    data: { verified: true },
  });

  // Find or create user
  let userId: string;
  const resolvedType = userType || 'WORKER';

  if (resolvedType === 'WORKER') {
    let worker = await db.worker.findUnique({ where: { phone: session.phone } });
    if (!worker) {
      worker = await db.worker.create({
        data: {
          phone: session.phone,
          name: '',
          skills: [],
          city: '',
        },
      });
    }
    userId = worker.id;
  } else {
    let employer = await db.employer.findUnique({ where: { phone: session.phone } });
    if (!employer) {
      employer = await db.employer.create({
        data: {
          phone: session.phone,
          companyName: '',
        },
      });
    }
    userId = employer.id;
  }

  // Update session with user info
  await db.authSession.update({
    where: { id: sessionId },
    data: { userId, userType: resolvedType },
  });

  // Generate JWT
  const token = await new SignJWT({ userId, userType: resolvedType })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime('30d')
    .sign(JWT_SECRET);

  return NextResponse.json({
    token,
    userId,
    userType: resolvedType,
    isNewUser: resolvedType === 'WORKER'
      ? !(await db.worker.findUnique({ where: { id: userId } }))?.name
      : !(await db.employer.findUnique({ where: { id: userId } }))?.companyName,
  });
}
