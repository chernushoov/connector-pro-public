// GET /api/match/:id — Get match state + user decision
// POST /api/match/:id — Execute user action on match

import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { buildMatchContext, handleUserAction } from '@/lib/serverOrchestrator';
import { decideNextAction, getUserView } from '@/rules/decideNextAction';

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;

  const ctx = await buildMatchContext(id);
  if (!ctx) {
    return NextResponse.json({ error: 'Match not found' }, { status: 404 });
  }

  const decision = decideNextAction(ctx);
  const view = getUserView(ctx);

  return NextResponse.json({
    match: {
      id: ctx.match.id,
      state: ctx.match.state,
      reservedUntil: ctx.match.reservedUntil,
      lockExpiresAt: ctx.match.lockExpiresAt,
      settledAt: ctx.match.settledAt,
    },
    job: {
      id: ctx.job.id,
      title: ctx.job.title,
      location: ctx.job.location,
      startAt: ctx.job.startAt,
      endAt: ctx.job.endAt,
      payRate: ctx.job.payRate,
    },
    escrow: ctx.escrow ? {
      state: ctx.escrow.state,
      amount: ctx.escrow.amount,
      currency: ctx.escrow.currency,
    } : null,
    userAction: decision.userAction,
    nextDeadline: decision.nextDeadline,
    consequence: decision.consequenceMessage,
  });
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const { action } = await req.json();

  const validActions = ['SEND_PRESENCE_PING', 'DECLINE', 'FUND_ESCROW', 'OPEN_DISPUTE'];
  if (!validActions.includes(action)) {
    return NextResponse.json({ error: 'Invalid action' }, { status: 400 });
  }

  const result = await handleUserAction(id, action);

  return NextResponse.json({
    accepted: result.accepted,
    newState: result.newState,
  });
}
