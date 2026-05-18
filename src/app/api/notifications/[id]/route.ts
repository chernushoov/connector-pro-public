// PATCH /api/notifications/[id] — Mark notification as read
// DELETE /api/notifications/[id] — Delete notification

import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { SubjectType } from '@prisma/client';

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const userId = req.headers.get('x-user-id');
  const userType = req.headers.get('x-user-type') as SubjectType | null;
  if (!userId || !userType) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const { id } = await params;

  // Verify ownership
  const notification = await db.notification.findFirst({
    where: {
      id,
      recipientId: userId,
      recipientType: userType,
    },
  });

  if (!notification) {
    return NextResponse.json({ error: 'Notification not found' }, { status: 404 });
  }

  // Mark as read
  await db.notification.update({
    where: { id },
    data: { readAt: new Date() },
  });

  return NextResponse.json({ success: true });
}

export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const userId = req.headers.get('x-user-id');
  const userType = req.headers.get('x-user-type') as SubjectType | null;
  if (!userId || !userType) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const { id } = await params;

  // Verify ownership and delete
  const notification = await db.notification.findFirst({
    where: {
      id,
      recipientId: userId,
      recipientType: userType,
    },
  });

  if (!notification) {
    return NextResponse.json({ error: 'Notification not found' }, { status: 404 });
  }

  await db.notification.delete({
    where: { id },
  });

  return NextResponse.json({ success: true });
}
