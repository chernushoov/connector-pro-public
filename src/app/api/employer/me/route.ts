// GET /api/employer/me — Employer profile
// PATCH /api/employer/me — Update employer profile (companyName, contactName, city, description)

import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { updateEmployerSchema, validateBody } from '@/lib/validation';

const IS_DEMO =
  process.env.DEMO_MODE === '1' || process.env.NEXT_PUBLIC_DEMO_MODE === '1';

const demoEmployer = {
  id: 'demo-employer-stub',
  phone: '+972500000001',
  companyName: 'Demo Hospitality LLC',
  contactName: 'Demo Manager',
  city: 'Tel Aviv',
  rating: 4.7,
  totalShifts: 24,
  description: 'Read-only demo employer. Connect a real database to enable live data.',
};

export async function GET(req: NextRequest) {
  const userId = req.headers.get('x-user-id');
  if (!userId) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  if (IS_DEMO) {
    return NextResponse.json({ employer: demoEmployer });
  }

  const employer = await db.employer.findUnique({ where: { id: userId } });
  if (!employer) {
    return NextResponse.json({ error: 'Employer not found' }, { status: 404 });
  }

  return NextResponse.json({ employer });
}

export async function PATCH(req: NextRequest) {
  const userId = req.headers.get('x-user-id');
  if (!userId) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
  }

  const validation = validateBody(body, updateEmployerSchema);
  if (!validation.success) {
    return NextResponse.json({ error: validation.error }, { status: 400 });
  }

  if (IS_DEMO) {
    return NextResponse.json({
      ok: true,
      employer: { ...demoEmployer, ...validation.data },
    });
  }

  const updated = await db.employer.update({
    where: { id: userId },
    data: validation.data,
  });

  return NextResponse.json({ ok: true, employer: updated });
}
