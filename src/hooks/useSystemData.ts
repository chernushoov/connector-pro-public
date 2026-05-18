// ═══════════════════════════════════════════════════════════════
// CONNECTOR 2036 — System Data Hooks (API-connected)
// Replaces in-memory systemStore with real API calls.
// Components use these hooks to get live server state.
// ═══════════════════════════════════════════════════════════════

'use client';

import { useState, useEffect, useCallback } from 'react';
import { fetchWithAuth } from './useAuth';
import { useAuthStore } from '@/store/authStore';
import {
  Match,
  Job,
  Escrow,
  Worker,
  Employer,
  AuditEvent,
  Penalty,
  MatchState,
  EscrowState,
  TrustTier,
  ShadowProfile,
} from '@/domain/entities';

// ─── Types ───────────────────────────────────────────────────

interface MatchDecision {
  userAction: {
    type: 'SEND_PRESENCE_PING' | 'DECLINE' | 'FUND_ESCROW' | 'OPEN_DISPUTE' | 'NONE';
    label: string;
    consequence?: string;
  };
  nextDeadline: number | null;
  consequenceMessage: string | null;
}

interface ActiveMatchData {
  match: Match | null;
  decision: MatchDecision | null;
  escrow: Escrow | null;
  job: Job | null;
  isLoading: boolean;
  error: string | null;
  refetch: () => void;
}

interface ProfileData {
  worker: (Worker & { shadow: ShadowProfile }) | null;
  employer: (Employer & { shadow: ShadowProfile }) | null;
  isLoading: boolean;
}

interface WalletData {
  escrows: Array<Escrow & { jobTitle?: string }>;
  totalHeld: number;
  totalReleased: number;
  totalDisputed: number;
  isLoading: boolean;
}

interface CaseFileData {
  auditTrail: AuditEvent[];
  penalties: Penalty[];
  shadow: ShadowProfile | null;
  tier: TrustTier;
  isLoading: boolean;
}

// ─── Active Match Hook ───────────────────────────────────────

export function useActiveMatchData(): ActiveMatchData {
  const { isAuthenticated } = useAuthStore();
  const [data, setData] = useState<{
    match: Match | null;
    decision: MatchDecision | null;
    escrow: Escrow | null;
    job: Job | null;
  }>({ match: null, decision: null, escrow: null, job: null });
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchMatch = useCallback(async () => {
    if (!isAuthenticated) return;

    try {
      setIsLoading(true);
      const res = await fetchWithAuth('/api/worker/me');
      if (!res.ok) {
        setError('Failed to load');
        return;
      }

      const profile = await res.json();

      if (profile.activeMatch) {
        // Fetch detailed match state
        const matchRes = await fetchWithAuth(`/api/match/${profile.activeMatch.id}`);
        if (matchRes.ok) {
          const matchData = await matchRes.json();
          setData({
            match: {
              id: matchData.id,
              jobId: matchData.jobId,
              workerId: matchData.workerId,
              employerId: matchData.employerId,
              state: matchData.state as MatchState,
              reservedUntil: matchData.reservedUntil,
              lockExpiresAt: matchData.lockExpiresAt,
              settledAt: matchData.settledAt,
              createdAt: matchData.createdAt,
            },
            decision: matchData.decision || null,
            escrow: matchData.escrow || null,
            job: matchData.job || null,
          });
          setError(null);
        }
      } else {
        setData({ match: null, decision: null, escrow: null, job: null });
      }
    } catch {
      setError('Network error');
    } finally {
      setIsLoading(false);
    }
  }, [isAuthenticated]);

  useEffect(() => {
    fetchMatch();
    // Poll every 10s for state updates
    const interval = setInterval(fetchMatch, 10000);
    return () => clearInterval(interval);
  }, [fetchMatch]);

  return { ...data, isLoading, error, refetch: fetchMatch };
}

// ─── Profile Hook ────────────────────────────────────────────

export function useProfileData(): ProfileData {
  const { isAuthenticated, userType } = useAuthStore();
  const [worker, setWorker] = useState<(Worker & { shadow: ShadowProfile }) | null>(null);
  const [employer, setEmployer] = useState<(Employer & { shadow: ShadowProfile }) | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    if (!isAuthenticated) return;

    async function fetchProfile() {
      setIsLoading(true);
      try {
        if (userType === 'WORKER') {
          const res = await fetchWithAuth('/api/worker/me');
          if (res.ok) {
            const data = await res.json();
            setWorker({
              id: data.id,
              name: data.name,
              phone: data.phone,
              skills: data.skills,
              city: data.city,
              shadow: {
                reliabilityScore: data.reliabilityScore,
                latencyScore: data.latencyScore,
                silenceRatio: data.silenceRatio,
                conflictHistoryScore: data.conflictHistoryScore,
                paymentFrictionScore: data.paymentFrictionScore,
                trustTier: data.trustTier as TrustTier,
              },
              status: data.status,
              createdAt: data.createdAt,
            });
          }
        }
      } catch {
        // Silent fail
      } finally {
        setIsLoading(false);
      }
    }

    fetchProfile();
  }, [isAuthenticated, userType]);

  return { worker, employer, isLoading };
}

// ─── Wallet Hook ─────────────────────────────────────────────

export function useWalletData(): WalletData {
  const { isAuthenticated } = useAuthStore();
  const [escrows, setEscrows] = useState<Array<Escrow & { jobTitle?: string }>>([]);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    if (!isAuthenticated) return;

    async function fetchWallet() {
      setIsLoading(true);
      try {
        const res = await fetchWithAuth('/api/worker/me');
        if (res.ok) {
          const data = await res.json();
          if (data.escrows) {
            setEscrows(data.escrows);
          }
        }
      } catch {
        // Silent fail
      } finally {
        setIsLoading(false);
      }
    }

    fetchWallet();
  }, [isAuthenticated]);

  const totalHeld = escrows
    .filter(e => ['FUNDED', 'HOLD'].includes(e.state))
    .reduce((sum, e) => sum + e.amount, 0);

  const totalReleased = escrows
    .filter(e => e.state === 'RELEASED')
    .reduce((sum, e) => sum + e.amount, 0);

  const totalDisputed = escrows
    .filter(e => e.state === 'DISPUTED')
    .reduce((sum, e) => sum + e.amount, 0);

  return { escrows, totalHeld, totalReleased, totalDisputed, isLoading };
}

// ─── Case File Hook ──────────────────────────────────────────

export function useCaseFileData(): CaseFileData {
  const { isAuthenticated } = useAuthStore();
  const [auditTrail, setAuditTrail] = useState<AuditEvent[]>([]);
  const [penalties, setPenalties] = useState<Penalty[]>([]);
  const [shadow, setShadow] = useState<ShadowProfile | null>(null);
  const [tier, setTier] = useState<TrustTier>(TrustTier.BRONZE);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    if (!isAuthenticated) return;

    async function fetchCaseFile() {
      setIsLoading(true);
      try {
        const res = await fetchWithAuth('/api/worker/me');
        if (res.ok) {
          const data = await res.json();
          setShadow({
            reliabilityScore: data.reliabilityScore,
            latencyScore: data.latencyScore,
            silenceRatio: data.silenceRatio,
            conflictHistoryScore: data.conflictHistoryScore,
            paymentFrictionScore: data.paymentFrictionScore,
            trustTier: data.trustTier as TrustTier,
          });
          setTier(data.trustTier as TrustTier);

          if (data.auditTrail) {
            setAuditTrail(data.auditTrail);
          }
          if (data.penalties) {
            setPenalties(data.penalties);
          }
        }
      } catch {
        // Silent fail
      } finally {
        setIsLoading(false);
      }
    }

    fetchCaseFile();
  }, [isAuthenticated]);

  return { auditTrail, penalties, shadow, tier, isLoading };
}

// ─── Action Hooks ────────────────────────────────────────────

export function useMatchActions() {
  const sendPresencePing = useCallback(async (matchId: string) => {
    const res = await fetchWithAuth(`/api/match/${matchId}`, {
      method: 'POST',
      body: JSON.stringify({ action: 'SEND_PRESENCE_PING' }),
    });
    return res.ok;
  }, []);

  const decline = useCallback(async (matchId: string) => {
    const res = await fetchWithAuth(`/api/match/${matchId}`, {
      method: 'POST',
      body: JSON.stringify({ action: 'DECLINE' }),
    });
    return res.ok;
  }, []);

  const fundEscrow = useCallback(async (matchId: string) => {
    const res = await fetchWithAuth(`/api/match/${matchId}`, {
      method: 'POST',
      body: JSON.stringify({ action: 'FUND_ESCROW' }),
    });
    return res.ok;
  }, []);

  const openDispute = useCallback(async (matchId: string) => {
    const res = await fetchWithAuth(`/api/match/${matchId}`, {
      method: 'POST',
      body: JSON.stringify({ action: 'OPEN_DISPUTE' }),
    });
    return res.ok;
  }, []);

  return { sendPresencePing, decline, fundEscrow, openDispute };
}
