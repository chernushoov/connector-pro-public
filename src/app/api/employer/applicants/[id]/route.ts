// POST /api/employer/applicants/[id] — Approve or reject an applicant
// Actions: approve, reject

import { NextRequest, NextResponse } from 'next/server';
import { MatchState } from '@prisma/client';
import { db } from '@/lib/db';

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const userId = req.headers.get('x-user-id');
  if (!userId) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const { id: matchId } = await params;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
  }

  const action = (body as { action?: string })?.action;

  if (!action || !['approve', 'reject'].includes(action)) {
    return NextResponse.json({ error: 'Invalid action. Must be "approve" or "reject"' }, { status: 400 });
  }

  // Verify match exists and belongs to employer
  const match = await db.match.findFirst({
    where: {
      id: matchId,
      employerId: userId,
    },
    include: {
      job: true,
    },
  });

  if (!match) {
    return NextResponse.json({ error: 'Application not found' }, { status: 404 });
  }

  // Verify match is in a state that can be approved/rejected
  const validStates: MatchState[] = [MatchState.CANDIDATE, MatchState.OBSERVED];
  if (!validStates.includes(match.state)) {
    return NextResponse.json(
      { error: 'Application cannot be modified in current state' },
      { status: 400 }
    );
  }

  if (action === 'approve') {
    // Move to RESERVED state with reservation timeout
    const reservedUntil = new Date(Date.now() + 30 * 60 * 1000); // 30 min to accept

    await db.match.update({
      where: { id: matchId },
      data: {
        state: MatchState.RESERVED,
        reservedUntil,
      },
    });

    // Create notification for worker
    await db.notification.create({
      data: {
        recipientId: match.workerId,
        recipientType: 'WORKER',
        tone: 'CONFIRM',
        message: `Your application for "${match.job.title}" has been approved! Confirm within 30 minutes.`,
        matchId,
      },
    });

    return NextResponse.json({
      success: true,
      action: 'approved',
      newState: 'RESERVED',
      reservedUntil: reservedUntil.getTime(),
    });
  }

  if (action === 'reject') {
    // Move to ARCHIVED state
    await db.match.update({
      where: { id: matchId },
      data: {
        state: MatchState.ARCHIVED,
      },
    });

    // Create notification for worker
    await db.notification.create({
      data: {
        recipientId: match.workerId,
        recipientType: 'WORKER',
        tone: 'CONSEQUENCE',
        message: `Your application for "${match.job.title}" was not selected.`,
        matchId,
      },
    });

    return NextResponse.json({
      success: true,
      action: 'rejected',
      newState: 'ARCHIVED',
    });
  }

  return NextResponse.json({ error: 'Invalid action' }, { status: 400 });
}
