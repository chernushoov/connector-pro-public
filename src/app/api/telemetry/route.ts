// GET /api/telemetry — Minimal telemetry counters
// POST /api/telemetry — Increment a counter
//
// Counters: tasks_created, shifts_created, applications, page_views
// In-memory store (resets on cold start). Replace with DB when ready.

import { NextRequest, NextResponse } from 'next/server';

interface TelemetryBucket {
  count: number;
  lastUpdated: number;
}

// In-memory counters keyed by "metric:YYYY-MM-DD"
const counters = new Map<string, TelemetryBucket>();

function todayKey(metric: string): string {
  const d = new Date().toISOString().slice(0, 10);
  return `${metric}:${d}`;
}

function increment(metric: string, amount = 1): number {
  const key = todayKey(metric);
  const existing = counters.get(key);
  if (existing) {
    existing.count += amount;
    existing.lastUpdated = Date.now();
    return existing.count;
  }
  counters.set(key, { count: amount, lastUpdated: Date.now() });
  return amount;
}

function getToday(metric: string): number {
  return counters.get(todayKey(metric))?.count || 0;
}

// GET — read current counters
export async function GET() {
  const today = new Date().toISOString().slice(0, 10);

  return NextResponse.json({
    date: today,
    counters: {
      tasks_created: getToday('tasks_created'),
      shifts_created: getToday('shifts_created'),
      applications: getToday('applications'),
      page_views: getToday('page_views'),
      active_users: getToday('active_users'),
    },
    uptime: process.uptime(),
  });
}

// POST — increment a counter
export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { metric, amount } = body as { metric?: string; amount?: number };

    const allowed = ['tasks_created', 'shifts_created', 'applications', 'page_views', 'active_users'];
    if (!metric || !allowed.includes(metric)) {
      return NextResponse.json(
        { error: `Invalid metric. Allowed: ${allowed.join(', ')}` },
        { status: 400 },
      );
    }

    const newCount = increment(metric, amount || 1);

    return NextResponse.json({ ok: true, metric, count: newCount });
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
  }
}
