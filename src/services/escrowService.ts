// ═══════════════════════════════════════════════════════════════
// CONNECTOR 2036 — ESCROW SERVICE
// Money is never "yours". System holds it. System decides.
// You earn release through verification.
// ═══════════════════════════════════════════════════════════════

import { PaymentService } from '../fsm/orchestrator';
import { Escrow, EscrowState } from '../domain/entities';

// ─── Transaction Log ──────────────────────────────────────────

export interface EscrowTransaction {
  id: string;
  escrowId: string;
  type: 'FUND' | 'HOLD' | 'RELEASE' | 'REFUND' | 'FEE';
  amount: number;
  currency: string;
  fromId: string;
  toId: string;
  timestamp: number;
  status: 'PENDING' | 'COMPLETED' | 'FAILED';
  metadata?: Record<string, unknown>;
}

// ─── In-Memory Escrow Service ─────────────────────────────────

export class InMemoryPaymentService implements PaymentService {
  private transactions: EscrowTransaction[] = [];
  private balances: Map<string, number> = new Map();
  private idCounter = 0;

  async releaseFunds(escrowId: string, toWorkerId: string, amount: number): Promise<boolean> {
    const tx: EscrowTransaction = {
      id: `tx_${++this.idCounter}`,
      escrowId,
      type: 'RELEASE',
      amount,
      currency: 'ILS',
      fromId: `escrow_${escrowId}`,
      toId: toWorkerId,
      timestamp: Date.now(),
      status: 'COMPLETED',
    };

    this.transactions.push(tx);
    this.addBalance(toWorkerId, amount);
    return true;
  }

  async refund(escrowId: string, toEmployerId: string, amount: number): Promise<boolean> {
    const tx: EscrowTransaction = {
      id: `tx_${++this.idCounter}`,
      escrowId,
      type: 'REFUND',
      amount,
      currency: 'ILS',
      fromId: `escrow_${escrowId}`,
      toId: toEmployerId,
      timestamp: Date.now(),
      status: 'COMPLETED',
    };

    this.transactions.push(tx);
    this.addBalance(toEmployerId, amount);
    return true;
  }

  // ─── Additional Methods ─────────────────────────────────

  async fundEscrow(escrowId: string, fromEmployerId: string, amount: number): Promise<boolean> {
    const tx: EscrowTransaction = {
      id: `tx_${++this.idCounter}`,
      escrowId,
      type: 'FUND',
      amount,
      currency: 'ILS',
      fromId: fromEmployerId,
      toId: `escrow_${escrowId}`,
      timestamp: Date.now(),
      status: 'COMPLETED',
    };

    this.transactions.push(tx);
    this.deductBalance(fromEmployerId, amount);
    return true;
  }

  async collectFee(escrowId: string, fromId: string, amount: number, reason: string): Promise<boolean> {
    const tx: EscrowTransaction = {
      id: `tx_${++this.idCounter}`,
      escrowId,
      type: 'FEE',
      amount,
      currency: 'ILS',
      fromId,
      toId: 'PLATFORM',
      timestamp: Date.now(),
      status: 'COMPLETED',
      metadata: { reason },
    };

    this.transactions.push(tx);
    this.deductBalance(fromId, amount);
    return true;
  }

  // ─── Query ──────────────────────────────────────────────

  getTransactions(escrowId: string): EscrowTransaction[] {
    return this.transactions.filter(tx => tx.escrowId === escrowId);
  }

  getBalance(userId: string): number {
    return this.balances.get(userId) || 0;
  }

  getAllTransactions(): EscrowTransaction[] {
    return [...this.transactions];
  }

  getUserTransactions(userId: string): EscrowTransaction[] {
    return this.transactions.filter(
      tx => tx.fromId === userId || tx.toId === userId,
    );
  }

  // ─── Balance Helpers ────────────────────────────────────

  private addBalance(userId: string, amount: number): void {
    const current = this.balances.get(userId) || 0;
    this.balances.set(userId, current + amount);
  }

  private deductBalance(userId: string, amount: number): void {
    const current = this.balances.get(userId) || 0;
    this.balances.set(userId, current - amount);
  }

  // ─── Seed (for testing/demo) ────────────────────────────

  seedBalance(userId: string, amount: number): void {
    this.balances.set(userId, amount);
  }

  clear(): void {
    this.transactions = [];
    this.balances.clear();
  }
}

// ─── Escrow Calculator ────────────────────────────────────────

export function calculateEscrowAmount(
  payRate: number,
  durationHours: number,
  platformFeePercent: number = 10,
): { workerAmount: number; platformFee: number; totalRequired: number } {
  const workerAmount = payRate * durationHours;
  const platformFee = workerAmount * (platformFeePercent / 100);
  const totalRequired = workerAmount + platformFee;

  return { workerAmount, platformFee, totalRequired };
}

// ─── Create Initial Escrow ────────────────────────────────────

export function createEscrow(
  id: string,
  jobId: string,
  matchId: string,
  amount: number,
  currency: string = 'ILS',
): Escrow {
  return {
    id,
    jobId,
    matchId,
    amount,
    currency,
    state: EscrowState.NOT_FUNDED,
    holdReason: null,
    fundedAt: null,
    releasedAt: null,
    createdAt: Date.now(),
  };
}

// ─── Factory ──────────────────────────────────────────────────

export function createPaymentService(): InMemoryPaymentService {
  return new InMemoryPaymentService();
}
