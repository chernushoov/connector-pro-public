// ═══════════════════════════════════════════════════════════════
// CONNECTOR 2036 — AUTH & RATE-LIMIT MIDDLEWARE
// Verifies JWT on protected routes, injects user context.
// Applies rate limiting to all API routes.
// Public routes: /auth/*, /api/auth/*, /api/payments/webhook, /api/system/tick
// ═══════════════════════════════════════════════════════════════

import { NextRequest, NextResponse } from 'next/server';
import { jwtVerify } from 'jose';

if (!process.env.JWT_SECRET) {
  console.error('FATAL: JWT_SECRET environment variable is not set. Auth will not work.');
}
const JWT_SECRET = new TextEncoder().encode(process.env.JWT_SECRET || '');

// ─── CSRF PROTECTION (Double-Submit Cookie) ─────────────────────

const CSRF_COOKIE = 'csrf-token';
const CSRF_HEADER = 'x-csrf-token';
const CSRF_TOKEN_LENGTH = 32;

// State-changing methods that require CSRF validation
const CSRF_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

// API routes exempt from CSRF (webhooks, public endpoints)
const CSRF_EXEMPT = [
  '/api/auth/',           // Auth endpoints generate tokens, not user-action
  '/api/payments/webhook', // Stripe webhook
  '/api/system/tick',      // Cron
];

function generateCsrfToken(): string {
  const bytes = new Uint8Array(CSRF_TOKEN_LENGTH);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
}

function isCsrfExempt(pathname: string): boolean {
  return CSRF_EXEMPT.some(route => pathname.startsWith(route));
}

// ─── RATE LIMITING (Edge-compatible) ─────────────────────────────

interface RateLimitEntry {
  count: number;
  resetAt: number;
}

// In-memory store for Edge runtime
const rateLimitStore = new Map<string, RateLimitEntry>();

// Rate limit configurations per endpoint type
const RATE_LIMITS = {
  AUTH: { limit: 5, windowSeconds: 60 },       // Auth: 5/min (strict)
  PAYMENT: { limit: 10, windowSeconds: 60 },   // Payments: 10/min
  WRITE: { limit: 30, windowSeconds: 60 },     // Create/Update: 30/min
  READ: { limit: 100, windowSeconds: 60 },     // Read: 100/min
  DEFAULT: { limit: 60, windowSeconds: 60 },   // Default: 60/min
};

function getRateLimitConfig(pathname: string): { limit: number; windowSeconds: number } {
  if (pathname.startsWith('/api/auth')) return RATE_LIMITS.AUTH;
  if (pathname.startsWith('/api/payments')) return RATE_LIMITS.PAYMENT;
  if (pathname.includes('/create') || pathname.endsWith('/jobs')) return RATE_LIMITS.WRITE;
  return RATE_LIMITS.DEFAULT;
}

function checkRateLimit(key: string, config: { limit: number; windowSeconds: number }): {
  allowed: boolean;
  remaining: number;
  retryAfter?: number;
} {
  const now = Date.now();
  const windowMs = config.windowSeconds * 1000;

  // Cleanup old entries occasionally (1% chance per request)
  if (Math.random() < 0.01) {
    const entries = Array.from(rateLimitStore.entries());
    for (const [k, v] of entries) {
      if (v.resetAt < now) rateLimitStore.delete(k);
    }
  }

  const entry = rateLimitStore.get(key);

  if (!entry || entry.resetAt < now) {
    rateLimitStore.set(key, { count: 1, resetAt: now + windowMs });
    return { allowed: true, remaining: config.limit - 1 };
  }

  if (entry.count >= config.limit) {
    return {
      allowed: false,
      remaining: 0,
      retryAfter: Math.ceil((entry.resetAt - now) / 1000),
    };
  }

  entry.count++;
  return { allowed: true, remaining: config.limit - entry.count };
}

function getClientIP(req: NextRequest): string {
  return (
    req.headers.get('x-real-ip') ||
    req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
    req.headers.get('cf-connecting-ip') ||
    req.ip ||
    'unknown'
  );
}

// ─── ROUTE CONFIG ────────────────────────────────────────────────

// Routes that don't require authentication
const PUBLIC_ROUTES = [
  '/',                    // Main page with map (public browsing)
  '/login',
  '/register',
  '/auth',
  '/search',              // Search page
  '/api/auth',
  '/api/payments/webhook',
  '/api/system/tick',
  '/api/workers/nearby',  // Public map data
  '/api/jobs/open',       // Public job listings
  '/api/categories',      // Category list
];

// API routes that require admin auth (handled by their own auth)
const ADMIN_ROUTES = ['/api/admin'];

// Routes exempt from rate limiting
const RATE_LIMIT_EXEMPT = [
  '/api/payments/webhook',  // Stripe needs to reach us
  '/api/system/tick',       // Cron job
];

function isPublicRoute(pathname: string): boolean {
  return PUBLIC_ROUTES.some(route => {
    // Exact match for root path
    if (route === '/') return pathname === '/';
    // Prefix match for other routes
    return pathname.startsWith(route);
  });
}

function isAdminRoute(pathname: string): boolean {
  return ADMIN_ROUTES.some(route => pathname.startsWith(route));
}

function isApiRoute(pathname: string): boolean {
  return pathname.startsWith('/api/');
}

function isRateLimitExempt(pathname: string): boolean {
  return RATE_LIMIT_EXEMPT.some(route => pathname.startsWith(route));
}

// ─── MIDDLEWARE ──────────────────────────────────────────────────

export async function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;

  // Static assets and Next.js internals - skip everything
  if (
    pathname.startsWith('/_next') ||
    pathname.startsWith('/favicon') ||
    pathname.includes('.')
  ) {
    return NextResponse.next();
  }

  // Demo mode: skip all auth checks, allow full access.
  // We still need to inject x-user-id / x-user-type because route handlers
  // read those headers — without them every protected endpoint 401s.
  if (process.env.NEXT_PUBLIC_DEMO_MODE === '1' || process.env.DEMO_MODE === '1') {
    const requestHeaders = new Headers(req.headers);
    if (!requestHeaders.get('x-user-id')) {
      requestHeaders.set('x-user-id', 'demo-worker-stub');
      requestHeaders.set('x-user-type', 'WORKER');
    }
    return NextResponse.next({ request: { headers: requestHeaders } });
  }

  // ─── CSRF TOKEN GENERATION ────────────────────────────────────
  // Ensure every response has a CSRF cookie (readable by JS)
  const existingCsrf = req.cookies.get(CSRF_COOKIE)?.value;
  const needsCsrfCookie = !existingCsrf;

  // ─── RATE LIMITING (before auth) ───────────────────────────────
  if (isApiRoute(pathname) && !isRateLimitExempt(pathname)) {
    const ip = getClientIP(req);
    const config = getRateLimitConfig(pathname);
    const rateLimitKey = `${pathname}:${ip}`;
    const result = checkRateLimit(rateLimitKey, config);

    if (!result.allowed) {
      return NextResponse.json(
        {
          error: 'Too many requests. Please try again later.',
          retryAfter: result.retryAfter,
        },
        {
          status: 429,
          headers: {
            'Retry-After': String(result.retryAfter),
            'X-RateLimit-Remaining': '0',
          },
        },
      );
    }
  }

  // ─── CSRF VALIDATION (state-changing API requests) ─────────────
  if (
    isApiRoute(pathname) &&
    CSRF_METHODS.has(req.method) &&
    !isCsrfExempt(pathname)
  ) {
    const csrfCookie = req.cookies.get(CSRF_COOKIE)?.value;
    const csrfHeader = req.headers.get(CSRF_HEADER);

    if (!csrfCookie || !csrfHeader || csrfCookie !== csrfHeader) {
      return NextResponse.json(
        { error: 'CSRF token missing or invalid' },
        { status: 403 },
      );
    }
  }

  // Helper: attach CSRF cookie to response if needed
  function withCsrfCookie(response: NextResponse): NextResponse {
    if (needsCsrfCookie) {
      const newToken = generateCsrfToken();
      response.cookies.set(CSRF_COOKIE, newToken, {
        httpOnly: false,   // Must be readable by JavaScript
        secure: process.env.NODE_ENV === 'production',
        sameSite: 'lax',
        path: '/',
        maxAge: 86400,     // 24h
      });
    }
    return response;
  }

  // ─── PUBLIC ROUTES ─────────────────────────────────────────────
  if (isPublicRoute(pathname)) {
    return withCsrfCookie(NextResponse.next());
  }

  // Admin routes use their own auth (Bearer token)
  if (isAdminRoute(pathname)) {
    return withCsrfCookie(NextResponse.next());
  }

  // ─── AUTHENTICATION ────────────────────────────────────────────
  // Extract token from Authorization header or cookie
  const authHeader = req.headers.get('authorization');
  const tokenFromHeader = authHeader?.startsWith('Bearer ') ? authHeader.slice(7) : null;
  const tokenFromCookie = req.cookies.get('auth-token')?.value;
  const token = tokenFromHeader || tokenFromCookie;

  if (!token) {
    if (isApiRoute(pathname)) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    // Redirect to login for page routes
    const loginUrl = new URL('/login', req.url);
    loginUrl.searchParams.set('redirect', pathname);
    return withCsrfCookie(NextResponse.redirect(loginUrl));
  }

  // Verify JWT
  try {
    const { payload } = await jwtVerify(token, JWT_SECRET);
    const userId = payload.userId as string;
    const userType = payload.userType as string;

    if (!userId || !userType) {
      throw new Error('Invalid token payload');
    }

    // Inject user context into request headers for API routes
    const requestHeaders = new Headers(req.headers);
    requestHeaders.set('x-user-id', userId);
    requestHeaders.set('x-user-type', userType);

    return withCsrfCookie(NextResponse.next({
      request: { headers: requestHeaders },
    }));
  } catch {
    if (isApiRoute(pathname)) {
      return NextResponse.json({ error: 'Invalid or expired token' }, { status: 401 });
    }
    // Redirect to login
    const loginUrl = new URL('/login', req.url);
    loginUrl.searchParams.set('redirect', pathname);
    return withCsrfCookie(NextResponse.redirect(loginUrl));
  }
}

export const config = {
  matcher: [
    // Match all routes except static files
    '/((?!_next/static|_next/image|favicon.ico).*)',
  ],
};
