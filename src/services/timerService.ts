// ═══════════════════════════════════════════════════════════════
// CONNECTOR 2036 — TIMER SERVICE
// System doesn't wait. System counts down. Silence = action.
// ═══════════════════════════════════════════════════════════════

import { TimerService } from '../fsm/orchestrator';

// ─── In-Memory Timer (for client-side / development) ──────────

export class InMemoryTimerService implements TimerService {
  private timers: Map<string, NodeJS.Timeout> = new Map();
  private timerMeta: Map<string, { expiresAt: number; matchId: string }> = new Map();

  setTimer(id: string, durationMs: number, callback: () => void): void {
    // Cancel existing timer with same ID
    this.cancelTimer(id);

    const timeout = setTimeout(() => {
      this.timers.delete(id);
      this.timerMeta.delete(id);
      callback();
    }, durationMs);

    this.timers.set(id, timeout);
    this.timerMeta.set(id, {
      expiresAt: Date.now() + durationMs,
      matchId: id.split('_')[1] || '',
    });
  }

  cancelTimer(id: string): void {
    const existing = this.timers.get(id);
    if (existing) {
      clearTimeout(existing);
      this.timers.delete(id);
      this.timerMeta.delete(id);
    }
  }

  getActiveTimers(): Array<{ id: string; expiresAt: number; matchId: string }> {
    const result: Array<{ id: string; expiresAt: number; matchId: string }> = [];
    this.timerMeta.forEach((meta, id) => {
      result.push({ id, ...meta });
    });
    return result;
  }

  getRemainingMs(id: string): number | null {
    const meta = this.timerMeta.get(id);
    if (!meta) return null;
    return Math.max(0, meta.expiresAt - Date.now());
  }

  clearAll(): void {
    this.timers.forEach(timeout => clearTimeout(timeout));
    this.timers.clear();
    this.timerMeta.clear();
  }
}

// ─── Accelerated Timer (for testing) ──────────────────────────

export class AcceleratedTimerService implements TimerService {
  private callbacks: Map<string, { executeAt: number; callback: () => void }> = new Map();
  private currentTime: number;

  constructor(startTime: number = 0) {
    this.currentTime = startTime;
  }

  setTimer(id: string, durationMs: number, callback: () => void): void {
    this.cancelTimer(id);
    this.callbacks.set(id, {
      executeAt: this.currentTime + durationMs,
      callback,
    });
  }

  cancelTimer(id: string): void {
    this.callbacks.delete(id);
  }

  /**
   * Advance time and trigger any expired timers.
   */
  advanceTime(ms: number): void {
    this.currentTime += ms;
    const expired: string[] = [];

    this.callbacks.forEach((entry, id) => {
      if (entry.executeAt <= this.currentTime) {
        expired.push(id);
      }
    });

    for (const id of expired) {
      const entry = this.callbacks.get(id);
      this.callbacks.delete(id);
      entry?.callback();
    }
  }

  getCurrentTime(): number {
    return this.currentTime;
  }

  getPendingTimers(): string[] {
    return Array.from(this.callbacks.keys());
  }
}

// ─── Factory ──────────────────────────────────────────────────

export function createTimerService(): InMemoryTimerService {
  return new InMemoryTimerService();
}

export function createTestTimerService(startTime: number = 0): AcceleratedTimerService {
  return new AcceleratedTimerService(startTime);
}
