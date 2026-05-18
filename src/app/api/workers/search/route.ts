// GET /api/workers/search — Search workers (for employers to find workers)

import { NextRequest, NextResponse } from 'next/server';
import { TrustTier, Prisma } from '@prisma/client';
import { db } from '@/lib/db';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);

  const rawQuery = searchParams.get('query') ?? searchParams.get('q');
  const query = rawQuery?.trim().toLowerCase();
  const limit = Math.min(parseInt(searchParams.get('limit') || '20'), 50);
  const offset = parseInt(searchParams.get('offset') || '0');
  const skills = searchParams.get('skills')?.split(',').filter(Boolean);
  const minRating = searchParams.get('minRating') ? parseFloat(searchParams.get('minRating')!) : undefined;
  const verifiedOnly = searchParams.get('verified') === 'true';
  const city = searchParams.get('city');

  // Build where clause using Prisma type
  const where: Prisma.WorkerWhereInput = {};

  // Only verified workers (non-BRONZE tier)
  if (verifiedOnly) {
    where.trustTier = { not: TrustTier.BRONZE };
  }

  // Filter by skills
  if (skills?.length) {
    where.skills = { hasSome: skills };
  }

  // Filter by minimum rating (reliabilityScore is 0-100, rating is 0-5)
  if (minRating) {
    where.reliabilityScore = { gte: minRating * 20 };
  }

  // Filter by city
  if (city) {
    where.city = { contains: city, mode: 'insensitive' };
  }

  // Text search
  if (query) {
    where.OR = [
      { name: { contains: query, mode: 'insensitive' } },
      { city: { contains: query, mode: 'insensitive' } },
      { skills: { hasSome: [query] } },
    ];
  }

  // Get workers
  const workers = await db.worker.findMany({
    where,
    orderBy: [
      { reliabilityScore: 'desc' },
      { trustTier: 'asc' },
    ],
    skip: offset,
    take: limit,
  });

  // Get total count
  const total = await db.worker.count({ where });

  // Transform to frontend format
  const results = workers.map(worker => ({
    id: worker.id,
    name: worker.name,
    phone: worker.phone,
    photoUrl: undefined, // Worker model doesn't have photoUrl
    city: worker.city,
    skills: worker.skills,
    specialization: worker.skills.slice(0, 2).join(' & ') || 'General Labor',
    rating: worker.reliabilityScore / 20, // Convert 0-100 to 0-5
    reviewCount: 0, // TODO: Add reviews
    hourlyRate: 50, // TODO: Add rate to worker model
    completedShifts: 0, // TODO: Calculate from matches
    isVerified: worker.trustTier !== TrustTier.BRONZE,
    isPro: worker.trustTier === TrustTier.PLATINUM,
    availabilityStatus: 'available' as const,
    reliabilityScore: worker.reliabilityScore,
    trustTier: worker.trustTier,
    hasCar: worker.skills.includes('driving') || worker.skills.includes('car'),
    hasTools: worker.skills.includes('tools'),
  }));

  return NextResponse.json({
    workers: results,
    total,
    offset,
    limit,
    hasMore: offset + results.length < total,
  });
}
