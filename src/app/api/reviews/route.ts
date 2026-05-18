// GET /api/reviews — Get reviews for current user
// POST /api/reviews — Create a new review

import { NextRequest, NextResponse } from 'next/server';
import { SubjectType } from '@prisma/client';
import { db } from '@/lib/db';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const userId = req.headers.get('x-user-id');
  const userType = req.headers.get('x-user-type') as SubjectType | null;

  if (!userId || !userType) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const { searchParams } = new URL(req.url);
  const limit = Math.min(parseInt(searchParams.get('limit') || '20'), 50);
  const offset = parseInt(searchParams.get('offset') || '0');
  const ratingFilter = searchParams.get('rating');

  // Build where clause - get reviews for current user as target
  const where: {
    targetId: string;
    targetType: SubjectType;
    rating?: number;
  } = {
    targetId: userId,
    targetType: userType,
  };

  if (ratingFilter && ratingFilter !== 'all') {
    where.rating = parseInt(ratingFilter);
  }

  // Get reviews
  const reviews = await db.review.findMany({
    where,
    orderBy: { createdAt: 'desc' },
    skip: offset,
    take: limit,
  });

  // Get total count
  const total = await db.review.count({ where });

  // Get rating statistics
  const allReviews = await db.review.findMany({
    where: {
      targetId: userId,
      targetType: userType,
    },
    select: { rating: true },
  });

  const distribution: Record<number, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  allReviews.forEach(r => {
    distribution[r.rating] = (distribution[r.rating] || 0) + 1;
  });

  const averageRating = allReviews.length > 0
    ? allReviews.reduce((sum, r) => sum + r.rating, 0) / allReviews.length
    : 0;

  // Transform to frontend format
  const formattedReviews = reviews.map(review => ({
    id: review.id,
    authorId: review.authorId,
    authorName: review.authorName,
    targetId: review.targetId,
    targetType: review.targetType.toLowerCase(),
    rating: review.rating,
    comment: review.comment || '',
    shiftId: review.matchId,
    shiftTitle: review.shiftTitle || '',
    isFromEmployer: review.authorType === SubjectType.EMPLOYER,
    createdAt: review.createdAt.toISOString(),
  }));

  return NextResponse.json({
    reviews: formattedReviews,
    total,
    averageRating,
    distribution,
    hasMore: offset + reviews.length < total,
  });
}

export async function POST(req: NextRequest) {
  const userId = req.headers.get('x-user-id');
  const userType = req.headers.get('x-user-type') as SubjectType | null;

  if (!userId || !userType) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  let body: {
    targetId: string;
    targetType: SubjectType;
    rating: number;
    comment?: string;
    matchId?: string;
    shiftTitle?: string;
  };

  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
  }

  // Validate rating
  if (!body.rating || body.rating < 1 || body.rating > 5) {
    return NextResponse.json({ error: 'Rating must be between 1 and 5' }, { status: 400 });
  }

  if (!body.targetId || !body.targetType) {
    return NextResponse.json({ error: 'Target ID and type are required' }, { status: 400 });
  }

  // Get author name
  let authorName = 'Unknown';
  if (userType === SubjectType.WORKER) {
    const worker = await db.worker.findUnique({ where: { id: userId } });
    authorName = worker?.name || 'Worker';
  } else {
    const employer = await db.employer.findUnique({ where: { id: userId } });
    authorName = employer?.companyName || 'Employer';
  }

  // Create review
  const review = await db.review.create({
    data: {
      authorId: userId,
      authorType: userType,
      authorName,
      targetId: body.targetId,
      targetType: body.targetType,
      rating: body.rating,
      comment: body.comment,
      matchId: body.matchId,
      shiftTitle: body.shiftTitle,
    },
  });

  return NextResponse.json({
    success: true,
    review: {
      id: review.id,
      rating: review.rating,
      comment: review.comment,
      createdAt: review.createdAt.toISOString(),
    },
  });
}
