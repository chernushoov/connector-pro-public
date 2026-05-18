// POST /api/system/tick
// System tick — checks expired timers, triggers state transitions.
// Called by cron every minute.
// Protected by API key.

import { NextRequest, NextResponse } from 'next/server';
import { systemTick } from '@/lib/serverOrchestrator';

export async function POST(req: NextRequest) {
  // Verify cron secret (Vercel sends this header)
  const authHeader = req.headers.get('authorization');
  const cronSecret = process.env.CRON_SECRET;

  if (cronSecret && authHeader !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const result = await systemTick();

  return NextResponse.json({
    ok: true,
    processed: result.processed,
    timestamp: Date.now(),
  });
}
