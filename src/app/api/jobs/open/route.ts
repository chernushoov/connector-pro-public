// GET /api/jobs/open — Get open jobs for workers to apply
// Public endpoint for browsing available shifts

import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { IS_DEMO, demoJobs } from '@/lib/demo-data';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);

  const query = searchParams.get('query')?.toLowerCase();
  const limit = parseInt(searchParams.get('limit') || '20');
  const offset = parseInt(searchParams.get('offset') || '0');
  const skills = searchParams.get('skills')?.split(',').filter(Boolean);

  if (IS_DEMO) {
    let jobs = demoJobs;
    if (query) jobs = jobs.filter(j => j.title.toLowerCase().includes(query));
    if (skills?.length)
      jobs = jobs.filter(j => j.requirements.some(r => skills.includes(r)));
    return NextResponse.json({
      jobs: jobs.slice(offset, offset + limit),
      total: jobs.length,
    });
  }
  const minRate = searchParams.get('minRate') ? parseFloat(searchParams.get('minRate')!) : undefined;
  const today = searchParams.get('today') === 'true';
  const instant = searchParams.get('instant') === 'true';

  // Build date filter
  const now = new Date();
  const dateFilter: { gte?: Date; lt?: Date } = { gte: now };
  if (today) {
    const endOfDay = new Date(now);
    endOfDay.setHours(23, 59, 59, 999);
    dateFilter.lt = endOfDay;
  }

  // Get open jobs
  const jobs = await db.job.findMany({
    where: {
      state: 'OPEN',
      startAt: dateFilter,
      ...(minRate ? { payRate: { gte: minRate } } : {}),
      ...(skills?.length ? {
        requirements: { hasSome: skills },
      } : {}),
      ...(query ? {
        OR: [
          { title: { contains: query, mode: 'insensitive' } },
          { description: { contains: query, mode: 'insensitive' } },
          { address: { contains: query, mode: 'insensitive' } },
          { requirements: { hasSome: [query] } },
        ],
      } : {}),
    },
    include: {
      employer: {
        select: {
          id: true,
          companyName: true,
          reliabilityScore: true,
          trustTier: true,
        },
      },
      matches: {
        where: {
          state: { notIn: ['ARCHIVED', 'FAILED'] },
        },
        select: { id: true },
      },
    },
    orderBy: [
      { startAt: 'asc' },
      { payRate: 'desc' },
    ],
    skip: offset,
    take: limit,
  });

  // Get total count for pagination
  const total = await db.job.count({
    where: {
      state: 'OPEN',
      startAt: { gte: now },
    },
  });

  // Transform for frontend (ShiftPosting format)
  const shifts = jobs.map(job => {
    const startAt = new Date(job.startAt);
    const endAt = new Date(job.endAt);
    const hours = (endAt.getTime() - startAt.getTime()) / (1000 * 60 * 60);
    const isToday = startAt.toDateString() === now.toDateString();
    const startsWithin2Hours = (startAt.getTime() - now.getTime()) < 2 * 60 * 60 * 1000;

    return {
      id: job.id,
      title: job.title,
      description: job.description || '',
      employer: {
        id: job.employer.id,
        name: job.employer.companyName,
        company: job.employer.companyName,
        rating: Math.min(5, 3.5 + (job.employer.reliabilityScore / 100) * 1.5),
        isVerified: job.employer.trustTier !== 'BRONZE',
      },
      location: {
        latitude: job.locationLat,
        longitude: job.locationLng,
        address: job.address,
      },
      city: job.address.split(',').pop()?.trim() || 'Israel',
      date: job.startAt.toISOString(),
      startTime: startAt.toTimeString().slice(0, 5),
      endTime: endAt.toTimeString().slice(0, 5),
      urgency: startsWithin2Hours ? 'instant' : isToday ? 'today' : 'scheduled',
      baseRate: job.payRate,
      surgeMultiplier: startsWithin2Hours ? 1.2 : 1.0,
      totalEstimate: Math.round(job.payRate * hours * (startsWithin2Hours ? 1.2 : 1.0)),
      paymentGuarantee: true,
      slots: 1, // Single slot per job in current model
      filled: 0,
      applicants: job.matches.length,
      requirements: {
        needsCar: job.requirements.includes('car'),
        needsTools: job.requirements.includes('tools'),
        minRating: 3.5,
      },
      requiredSkills: job.requirements,
      status: 'open',
      isInstant: startsWithin2Hours,
      hasEscrow: true,
      hasInsurance: false,
      createdAt: job.createdAt.toISOString(),
      viewCount: 0, // TODO: Track views
    };
  });

  return NextResponse.json({
    shifts,
    total,
    offset,
    limit,
    hasMore: offset + shifts.length < total,
  });
}
