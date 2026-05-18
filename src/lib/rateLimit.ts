// ═══════════════════════════════════════════════════════════════
// CONNECTOR 2036 — RATE LIMITING
// Simple in-memory rate limiter for API protection.
// For production scale (1000+ users), consider Upstash Redis.
// ═══════════════════════════════════════════════════════════════

interface RateLimitEntry {
  count: number;
  resetAt: number;
}

// In-memory store (works for single instance, use Redis for multi-instance)
const rateLimitStore = new Map<string, RateLimitEntry>();

// Cleanup old entries periodically
const CLEANUP_INTERVAL = 60 * 1000; // 1 minute
let lastCleanup = Date.now();

function cleanupExpired() {
  const now = Date.now();
  if (now - lastCleanup < CLEANUP_INTERVAL) return;

  lastCleanup = now;
  const entries = Array.from(rateLimitStore.entries());
  for (const [key, entry] of entries) {
    if (entry.resetAt < now) {
      rateLimitStore.delete(key);
    }
  }
}

export interface RateLimitConfig {
  // Maximum requests allowed in the window
  limit: number;
  // Time window in seconds
  windowSeconds: number;
}

export interface RateLimitResult {
  success: boolean;
  remaining: number;
  resetAt: number;
  retryAfterSeconds?: number;
}

// Preset configurations for different endpoint types
export const RATE_LIMITS = {
  // Auth endpoints - strict limits
  AUTH: { limit: 5, windowSeconds: 60 },          // 5 per minute
  AUTH_VERIFY: { limit: 10, windowSeconds: 60 },  // 10 per minute

  // Write operations
  CREATE: { limit: 30, windowSeconds: 60 },       // 30 per minute
  UPDATE: { limit: 60, windowSeconds: 60 },       // 60 per minute

  // Read operations - more permissive
  READ: { limit: 100, windowSeconds: 60 },        // 100 per minute

  // Search/List - moderate
  SEARCH: { limit: 60, windowSeconds: 60 },       // 60 per minute

  // Payment operations - strict
  PAYMENT: { limit: 10, windowSeconds: 60 },      // 10 per minute

  // Admin operations
  ADMIN: { limit: 100, windowSeconds: 60 },       // 100 per minute

  // Global fallback
  DEFAULT: { limit: 60, windowSeconds: 60 },      // 60 per minute
} as const;

/**
 * Check rate limit for a given identifier (IP or user ID)
 */
export function checkRateLimit(
  identifier: string,
  config: RateLimitConfig = RATE_LIMITS.DEFAULT,
): RateLimitResult {
  cleanupExpired();

  const now = Date.now();
  const windowMs = config.windowSeconds * 1000;
  const key = `${identifier}`;

  const entry = rateLimitStore.get(key);

  // No existing entry or window expired
  if (!entry || entry.resetAt < now) {
    const newEntry: RateLimitEntry = {
      count: 1,
      resetAt: now + windowMs,
    };
    rateLimitStore.set(key, newEntry);

    return {
      success: true,
      remaining: config.limit - 1,
      resetAt: newEntry.resetAt,
    };
  }

  // Within window, check limit
  if (entry.count >= config.limit) {
    const retryAfterSeconds = Math.ceil((entry.resetAt - now) / 1000);
    return {
      success: false,
      remaining: 0,
      resetAt: entry.resetAt,
      retryAfterSeconds,
    };
  }

  // Increment counter
  entry.count++;
  rateLimitStore.set(key, entry);

  return {
    success: true,
    remaining: config.limit - entry.count,
    resetAt: entry.resetAt,
  };
}

/**
 * Create a rate limit key from request info
 */
export function getRateLimitKey(
  ip: string | null,
  userId: string | null,
  endpoint: string,
): string {
  // Prefer user ID for authenticated requests, fall back to IP
  const identifier = userId || ip || 'anonymous';
  return `${endpoint}:${identifier}`;
}

/**
 * Get client IP from request headers
 */
export function getClientIP(headers: Headers): string | null {
  // Vercel/Cloudflare headers
  return (
    headers.get('x-real-ip') ||
    headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
    headers.get('cf-connecting-ip') ||
    null
  );
}

/**
 * Create rate limit response headers
 */
export function rateLimitHeaders(result: RateLimitResult): Record<string, string> {
  return {
    'X-RateLimit-Remaining': String(result.remaining),
    'X-RateLimit-Reset': String(Math.ceil(result.resetAt / 1000)),
    ...(result.retryAfterSeconds && { 'Retry-After': String(result.retryAfterSeconds) }),
  };
}
