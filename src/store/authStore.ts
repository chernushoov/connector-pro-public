// ═══════════════════════════════════════════════════════════════
// CONNECTOR 2036 — AUTH STORE
// Manages authentication state: token, user info, login flow.
// Token stored in localStorage + cookie (for middleware).
// ═══════════════════════════════════════════════════════════════

import { create } from 'zustand';

export type UserType = 'WORKER' | 'EMPLOYER';

export interface AuthState {
  token: string | null;
  userId: string | null;
  userType: UserType | null;
  isNewUser: boolean;
  isAuthenticated: boolean;

  // Login flow state
  loginStep: 'phone' | 'otp' | 'done';
  sessionId: string | null;
  phone: string | null;
  isLoading: boolean;
  error: string | null;
  // Dev/demo only: code echoed by API when Twilio is not configured.
  // Used to surface the OTP in the UI so testers can complete the flow.
  devCode: string | null;
}

export interface AuthActions {
  // Login flow
  sendCode: (phone: string, userType: UserType) => Promise<void>;
  verifyCode: (code: string) => Promise<void>;

  // Session management
  logout: () => void;
  restoreSession: () => void;

  // Helpers
  clearError: () => void;
}

const TOKEN_KEY = 'connector-auth-token';
const USER_KEY = 'connector-auth-user';

function setAuthCookie(token: string) {
  const secure = window.location.protocol === 'https:' ? '; Secure' : '';
  document.cookie = `auth-token=${token}; path=/; max-age=${30 * 24 * 60 * 60}; SameSite=Lax${secure}`;
}

function clearAuthCookie() {
  document.cookie = 'auth-token=; path=/; max-age=0';
}

export const useAuthStore = create<AuthState & AuthActions>((set, get) => ({
  token: null,
  userId: null,
  userType: null,
  isNewUser: false,
  isAuthenticated: false,
  loginStep: 'phone',
  sessionId: null,
  phone: null,
  isLoading: false,
  error: null,
  devCode: null,

  sendCode: async (phone: string, userType: UserType) => {
    set({ isLoading: true, error: null, phone, userType, devCode: null });

    try {
      const res = await fetch('/api/auth/send-code', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone }),
      });

      const data = await res.json();

      if (!res.ok) {
        set({ isLoading: false, error: data.error || 'Failed to send code' });
        return;
      }

      set({
        isLoading: false,
        loginStep: 'otp',
        sessionId: data.sessionId,
        devCode: typeof data.devCode === 'string' ? data.devCode : null,
      });
    } catch {
      set({ isLoading: false, error: 'Network error. Try again.' });
    }
  },

  verifyCode: async (code: string) => {
    const { sessionId, userType } = get();
    if (!sessionId) return;

    set({ isLoading: true, error: null });

    try {
      const res = await fetch('/api/auth/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sessionId, code, userType }),
      });

      const data = await res.json();

      if (!res.ok) {
        set({ isLoading: false, error: data.error || 'Verification failed' });
        return;
      }

      // Save to localStorage
      localStorage.setItem(TOKEN_KEY, data.token);
      localStorage.setItem(USER_KEY, JSON.stringify({
        userId: data.userId,
        userType: data.userType,
        isNewUser: data.isNewUser,
      }));

      // Set cookie for middleware
      setAuthCookie(data.token);

      set({
        isLoading: false,
        loginStep: 'done',
        token: data.token,
        userId: data.userId,
        userType: data.userType,
        isNewUser: data.isNewUser,
        isAuthenticated: true,
      });
    } catch {
      set({ isLoading: false, error: 'Network error. Try again.' });
    }
  },

  logout: () => {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(USER_KEY);
    clearAuthCookie();

    set({
      token: null,
      userId: null,
      userType: null,
      isNewUser: false,
      isAuthenticated: false,
      loginStep: 'phone',
      sessionId: null,
      phone: null,
      error: null,
      devCode: null,
    });
  },

  restoreSession: () => {
    try {
      const token = localStorage.getItem(TOKEN_KEY);
      const userStr = localStorage.getItem(USER_KEY);

      if (token && userStr) {
        const user = JSON.parse(userStr);
        setAuthCookie(token);

        set({
          token,
          userId: user.userId,
          userType: user.userType,
          isNewUser: user.isNewUser || false,
          isAuthenticated: true,
          loginStep: 'done',
        });
      }
    } catch {
      // Corrupted storage, clear it
      localStorage.removeItem(TOKEN_KEY);
      localStorage.removeItem(USER_KEY);
      clearAuthCookie();
    }
  },

  clearError: () => set({ error: null }),
}));
