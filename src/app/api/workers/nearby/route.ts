// GET /api/workers/nearby — Get workers near a location (for map)
// Public endpoint (no auth required) for Free World view

import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { IS_DEMO, demoWorkers } from '@/lib/demo-data';

// Force dynamic rendering (uses request.url for query params)
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);

  const lat = parseFloat(searchParams.get('lat') || '32.0853'); // Default: Tel Aviv
  const lng = parseFloat(searchParams.get('lng') || '34.7818');
  const radius = parseFloat(searchParams.get('radius') || '10'); // km
  const limit = parseInt(searchParams.get('limit') || '50');
  const skills = searchParams.get('skills')?.split(',').filter(Boolean);

  if (IS_DEMO) {
    let workers = demoWorkers;
    if (skills?.length)
      workers = workers.filter(w => w.skills.some(s => skills.includes(s)));
    return NextResponse.json({ workers: workers.slice(0, limit), total: workers.length });
  }

  // Get workers with IDLE status (available for work)
  const workers = await db.worker.findMany({
    where: {
      status: 'IDLE',
      ...(skills?.length ? {
        skills: { hasSome: skills },
      } : {}),
    },
    select: {
      id: true,
      name: true,
      skills: true,
      city: true,
      trustTier: true,
      reliabilityScore: true,
      // Note: We don't expose phone publicly
    },
    take: limit,
    orderBy: { reliabilityScore: 'desc' },
  });

  // Transform for frontend
  // Note: Since we don't have lat/lng for workers in schema,
  // we'll add mock coordinates based on city for now
  // TODO: Add locationLat/locationLng to Worker model
  const workersWithLocation = workers.map((w, index) => {
    // Generate slightly different coordinates for each worker
    const offset = index * 0.002;
    return {
      id: w.id,
      name: w.name,
      skills: w.skills,
      city: w.city,
      trustTier: w.trustTier,
      rating: Math.min(5, 3.5 + (w.reliabilityScore / 100) * 1.5), // Convert reliability to 3.5-5 rating
      isVerified: w.trustTier !== 'BRONZE',
      location: {
        latitude: lat + (Math.random() - 0.5) * 0.02,
        longitude: lng + (Math.random() - 0.5) * 0.02,
        city: w.city,
      },
      availabilityStatus: 'available' as const,
    };
  });

  return NextResponse.json({
    workers: workersWithLocation,
    total: workers.length,
    center: { lat, lng },
    radius,
  });
}
