// ═══════════════════════════════════════════════════════════════
// CONNECTOR 2036 — Admin Authentication
// Admin access via secret key (for MVP).
// In production, replace with proper RBAC.
// ═══════════════════════════════════════════════════════════════

import { NextRequest } from 'next/server';

const ADMIN_SECRET = process.env.ADMIN_SECRET || 'dev-admin-secret';

/**
 * Verify admin access from request headers.
 * Expects: Authorization: Bearer <ADMIN_SECRET>
 */
export function verifyAdmin(req: NextRequest): boolean {
  const authHeader = req.headers.get('authorization');
  if (!authHeader) return false;

  const token = authHeader.replace('Bearer ', '');
  return token === ADMIN_SECRET;
}
