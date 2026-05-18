// GET /api/notifications — Get user notifications
// POST /api/notifications — Mark all as read

import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { SubjectType } from '@prisma/client';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const userId = req.headers.get('x-user-id');
  const userType = req.headers.get('x-user-type') as SubjectType | null;
  if (!userId || !userType) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const { searchParams } = new URL(req.url);
  const filter = searchParams.get('filter'); // 'all' | 'unread'
  const limit = Math.min(parseInt(searchParams.get('limit') || '50'), 100);
  const offset = parseInt(searchParams.get('offset') || '0');

  // Build where clause
  const where: {
    recipientId: string;
    recipientType: SubjectType;
    readAt?: null;
  } = {
    recipientId: userId,
    recipientType: userType,
  };

  if (filter === 'unread') {
    where.readAt = null;
  }

  // Get notifications
  const notifications = await db.notification.findMany({
    where,
    orderBy: { createdAt: 'desc' },
    skip: offset,
    take: limit,
  });

  // Get total and unread counts
  const [total, unreadCount] = await Promise.all([
    db.notification.count({
      where: {
        recipientId: userId,
        recipientType: userType,
      },
    }),
    db.notification.count({
      where: {
        recipientId: userId,
        recipientType: userType,
        readAt: null,
      },
    }),
  ]);

  // Map tone to type for frontend
  const toneToType: Record<string, string> = {
    ORDER: 'shift',
    WARNING: 'system',
    CONSEQUENCE: 'application',
    CONFIRM: 'message',
  };

  // Transform to frontend format
  const items = notifications.map((n) => ({
    id: n.id,
    type: toneToType[n.tone] || 'system',
    title: getTitleFromTone(n.tone),
    body: n.message,
    createdAt: n.createdAt.getTime(),
    isRead: !!n.readAt,
    actionUrl: n.matchId ? `/worker/my-tasks` : undefined,
    metadata: n.matchId ? { matchId: n.matchId } : undefined,
  }));

  return NextResponse.json({
    notifications: items,
    total,
    unreadCount,
    hasMore: offset + notifications.length < total,
  });
}

// POST /api/notifications — Mark all as read
export async function POST(req: NextRequest) {
  const userId = req.headers.get('x-user-id');
  const userType = req.headers.get('x-user-type') as SubjectType | null;
  if (!userId || !userType) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
  }

  const action = (body as { action?: string })?.action;

  if (action === 'markAllRead') {
    await db.notification.updateMany({
      where: {
        recipientId: userId,
        recipientType: userType,
        readAt: null,
      },
      data: {
        readAt: new Date(),
      },
    });

    return NextResponse.json({ success: true });
  }

  return NextResponse.json({ error: 'Invalid action' }, { status: 400 });
}

function getTitleFromTone(tone: string): string {
  switch (tone) {
    case 'ORDER':
      return 'New shift available';
    case 'WARNING':
      return 'Important notice';
    case 'CONSEQUENCE':
      return 'Update on your application';
    case 'CONFIRM':
      return 'Action confirmed';
    default:
      return 'Notification';
  }
}
