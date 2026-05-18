// POST /api/notifications/register-token
// Register a device FCM token for push notifications

import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';

export async function POST(req: NextRequest) {
  const userId = req.headers.get('x-user-id');
  const userType = req.headers.get('x-user-type') as 'WORKER' | 'EMPLOYER' | null;

  if (!userId || !userType) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const { token, platform } = await req.json();

  if (!token || !platform) {
    return NextResponse.json({ error: 'token and platform required' }, { status: 400 });
  }

  if (!['android', 'ios', 'web'].includes(platform)) {
    return NextResponse.json({ error: 'Invalid platform' }, { status: 400 });
  }

  // Upsert device token
  await db.deviceToken.upsert({
    where: { token },
    update: { userId, userType, platform, active: true },
    create: { userId, userType, token, platform },
  });

  return NextResponse.json({ registered: true });
}

// DELETE /api/notifications/register-token
// Unregister a device token (logout / app uninstall)
export async function DELETE(req: NextRequest) {
  const { token } = await req.json();

  if (!token) {
    return NextResponse.json({ error: 'token required' }, { status: 400 });
  }

  await db.deviceToken.updateMany({
    where: { token },
    data: { active: false },
  });

  return NextResponse.json({ unregistered: true });
}
