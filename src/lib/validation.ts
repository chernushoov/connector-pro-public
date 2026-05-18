// ═══════════════════════════════════════════════════════════════
// CONNECTOR 2036 — INPUT VALIDATION SCHEMAS
// Zod schemas for API request validation and sanitization.
// Prevents injection attacks, XSS, and malformed data.
// ═══════════════════════════════════════════════════════════════

import { z } from 'zod';

// ─── HELPER: Safe string validator ───────────────────────────────

function createSafeString(maxLength: number) {
  return z
    .string()
    .max(maxLength)
    .transform((val) => val.trim())
    .refine((val) => !/<[^>]*>/.test(val), 'HTML tags not allowed')
    .refine((val) => !/javascript:/i.test(val), 'Script injection not allowed');
}

// ─── COMMON SCHEMAS ──────────────────────────────────────────────

// Israeli phone number: +972XXXXXXXXX or 05XXXXXXXX
export const phoneSchema = z
  .string()
  .min(10, 'Phone number too short')
  .max(15, 'Phone number too long')
  .regex(/^(\+972|0)[0-9]{9,10}$/, 'Invalid phone number format');

// OTP code: 6 digits
export const otpCodeSchema = z
  .string()
  .length(6, 'Code must be 6 digits')
  .regex(/^[0-9]{6}$/, 'Code must contain only digits');

// UUID/CUID
export const idSchema = z
  .string()
  .min(1, 'ID is required')
  .max(50, 'ID too long')
  .regex(/^[a-zA-Z0-9_-]+$/, 'Invalid ID format');

// Name (2-100 chars, safe)
export const nameSchema = z
  .string()
  .min(2, 'Name must be at least 2 characters')
  .max(100, 'Name must be less than 100 characters')
  .transform((val) => val.trim())
  .refine((val) => !/<[^>]*>/.test(val), 'HTML tags not allowed');

// Email
export const emailSchema = z
  .string()
  .email('Invalid email format')
  .max(255, 'Email too long')
  .transform((val) => val.toLowerCase().trim());

// URL
export const urlSchema = z
  .string()
  .url('Invalid URL format')
  .max(2000, 'URL too long')
  .refine((val) => val.startsWith('https://'), 'URL must use HTTPS');

// Positive number
export const positiveNumberSchema = z
  .number()
  .positive('Must be a positive number')
  .finite('Must be a finite number');

// Currency amount (ILS)
export const amountSchema = z
  .number()
  .positive('Amount must be positive')
  .max(1000000, 'Amount too large')
  .transform((val) => Math.round(val * 100) / 100); // Round to 2 decimals

// Date (future)
export const futureDateSchema = z
  .string()
  .or(z.number())
  .transform((val) => new Date(val))
  .refine((date) => date > new Date(), 'Date must be in the future');

// Date (any)
export const dateSchema = z
  .string()
  .or(z.number())
  .transform((val) => new Date(val))
  .refine((date) => !isNaN(date.getTime()), 'Invalid date');

// ─── AUTH SCHEMAS ────────────────────────────────────────────────

export const sendCodeSchema = z.object({
  phone: phoneSchema,
});

export const verifyCodeSchema = z.object({
  sessionId: idSchema,
  code: otpCodeSchema,
  userType: z.enum(['WORKER', 'EMPLOYER']).optional(),
});

// ─── WORKER SCHEMAS ──────────────────────────────────────────────

export const skillSchema = z
  .string()
  .min(1)
  .max(50)
  .transform((val) => val.trim());

export const updateWorkerSchema = z.object({
  name: nameSchema.optional(),
  skills: z.array(skillSchema).max(20, 'Too many skills').optional(),
  city: createSafeString(100).optional(),
  bio: createSafeString(500).optional(),
  experience: z.number().int().min(0).max(50).optional(),
  hasCar: z.boolean().optional(),
  hasTools: z.boolean().optional(),
});

// ─── EMPLOYER SCHEMAS ────────────────────────────────────────────

export const updateEmployerSchema = z.object({
  companyName: nameSchema.optional(),
  contactName: nameSchema.optional(),
  city: createSafeString(100).optional(),
  description: createSafeString(1000).optional(),
});

// ─── JOB SCHEMAS ─────────────────────────────────────────────────

export const createJobSchema = z.object({
  title: z
    .string()
    .min(3, 'Title must be at least 3 characters')
    .max(200, 'Title too long')
    .transform((val) => val.trim()),
  description: createSafeString(2000).optional(),
  address: z
    .string()
    .min(5, 'Address must be at least 5 characters')
    .max(300, 'Address too long')
    .transform((val) => val.trim()),
  city: createSafeString(100).optional(),
  lat: z.number().min(-90).max(90).optional(),
  lon: z.number().min(-180).max(180).optional(),
  startAt: futureDateSchema,
  endAt: futureDateSchema,
  payRate: amountSchema.refine((val) => val >= 30, 'Pay rate must be at least 30 ILS/hour'),
  requiredSkills: z.array(skillSchema).max(10).optional(),
  slots: z.number().int().min(1).max(100).default(1),
});

// ─── MATCH SCHEMAS ───────────────────────────────────────────────

export const matchActionSchema = z.object({
  action: z.enum(['OBSERVE', 'LOCK', 'CANCEL', 'VERIFY', 'SETTLE', 'DISPUTE']),
  reason: createSafeString(500).optional(),
});

// ─── PAYMENT SCHEMAS ─────────────────────────────────────────────

export const createHoldSchema = z.object({
  matchId: idSchema,
  paymentMethodId: z.string().max(100).optional(),
});

export const captureSchema = z.object({
  matchId: idSchema,
});

export const refundSchema = z.object({
  matchId: idSchema,
  reason: z.enum(['duplicate', 'fraudulent', 'requested_by_customer']).optional(),
});

// ─── SEARCH SCHEMAS ──────────────────────────────────────────────

export const searchParamsSchema = z.object({
  lat: z.coerce.number().min(-90).max(90).optional(),
  lon: z.coerce.number().min(-180).max(180).optional(),
  radius: z.coerce.number().min(1).max(100).default(10),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  offset: z.coerce.number().int().min(0).default(0),
  skills: z.string().max(200).optional(),
  city: z.string().max(100).optional(),
  minPay: z.coerce.number().min(0).optional(),
  maxPay: z.coerce.number().max(10000).optional(),
});

// ─── PAGINATION SCHEMA ───────────────────────────────────────────

export const paginationSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

// ─── HELPER FUNCTIONS ────────────────────────────────────────────

/**
 * Validate request body with a Zod schema
 * Returns { success: true, data } or { success: false, error }
 */
export function validateBody<T>(
  body: unknown,
  schema: z.ZodSchema<T>,
): { success: true; data: T } | { success: false; error: string } {
  const result = schema.safeParse(body);
  if (result.success) {
    return { success: true, data: result.data };
  }
  const errorMessage = result.error.errors
    .map((e) => `${e.path.join('.')}: ${e.message}`)
    .join(', ');
  return { success: false, error: errorMessage };
}

/**
 * Validate URL search params with a Zod schema
 */
export function validateSearchParams<T>(
  searchParams: URLSearchParams,
  schema: z.ZodSchema<T>,
): { success: true; data: T } | { success: false; error: string } {
  const params: Record<string, string> = {};
  searchParams.forEach((value, key) => {
    params[key] = value;
  });
  return validateBody(params, schema);
}

/**
 * Sanitize string for safe output (remove potential XSS)
 */
export function sanitize(str: string): string {
  return str
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#x27;')
    .replace(/\//g, '&#x2F;');
}
