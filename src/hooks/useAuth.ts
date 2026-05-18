// ═══════════════════════════════════════════════════════════════
// CONNECTOR 2036 — useAuth Hook
// Provides auth state + authenticated API fetch utility.
// ═══════════════════════════════════════════════════════════════

'use client'

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useAuthStore } from '@/store/authStore';

/**
 * Hook that provides auth state and actions.
 * Automatically restores session on mount.
 */
export function useAuth() {
  const store = useAuthStore();

  useEffect(() => {
    store.restoreSession();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  return {
    isAuthenticated: store.isAuthenticated,
    userId: store.userId,
    userType: store.userType,
    isNewUser: store.isNewUser,
    logout: store.logout,
  };
}

/**
 * Hook that requires authentication.
 * Redirects to login if not authenticated.
 */
export function useRequireAuth() {
  const router = useRouter();
  const auth = useAuth();

  useEffect(() => {
    if (!auth.isAuthenticated) {
      router.push('/login');
    }
  }, [auth.isAuthenticated, router]);

  return auth;
}

/**
 * Read a cookie value by name.
 */
function getCookie(name: string): string | null {
  if (typeof document === 'undefined') return null;
  const match = document.cookie.match(new RegExp(`(?:^|; )${name}=([^;]*)`));
  return match ? decodeURIComponent(match[1]) : null;
}

/**
 * Make an authenticated API request.
 * Automatically includes the JWT token and CSRF token.
 */
export async function fetchWithAuth(
  url: string,
  options: RequestInit = {},
): Promise<Response> {
  const token = typeof window !== 'undefined'
    ? localStorage.getItem('connector-auth-token')
    : null;

  const headers = new Headers(options.headers);
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  if (!headers.has('Content-Type') && options.body) {
    headers.set('Content-Type', 'application/json');
  }

  // CSRF: include token from cookie in header for state-changing requests
  const method = (options.method || 'GET').toUpperCase();
  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) {
    const csrfToken = getCookie('csrf-token');
    if (csrfToken) {
      headers.set('X-CSRF-Token', csrfToken);
    }
  }

  const response = await fetch(url, { ...options, headers });

  // Handle token expiration
  if (response.status === 401) {
    if (typeof window !== 'undefined') {
      localStorage.removeItem('connector-auth-token');
      localStorage.removeItem('connector-auth-user');
      document.cookie = 'auth-token=; path=/; max-age=0';
      window.location.href = '/login';
    }
  }

  return response;
}
