// ═══════════════════════════════════════════════════════════════
// CONNECTOR 2036 — RISK ENGINE
// ML-powered risk assessment and mitigation
// ═══════════════════════════════════════════════════════════════

import type {
  IRiskEngine,
  RiskInput,
  RiskAssessment,
  Risk,
  Mitigation,
  RiskType,
  RiskSource,
} from '../types';
import type { TrustTier } from '@prisma/client';
import { db } from '@/lib/db';

// ═══════════════════════════════════════════════════════════════
// CONSTANTS
// ═══════════════════════════════════════════════════════════════

// Risk thresholds
const RISK_THRESHOLDS = {
  low: 0.25,
  medium: 0.50,
  high: 0.75,
  critical: 1.0,
};

// Trust score thresholds
const TRUST_THRESHOLDS = {
  veryLow: 30,
  low: 50,
  medium: 70,
  high: 85,
};

// Client stats thresholds
const CLIENT_THRESHOLDS = {
  newClientOrders: 3,           // Less than this = new client risk
  lowPaymentRate: 0.8,          // Below this = payment delay risk
  highDisputeRate: 0.15,        // Above this = dispute prone
  maxPaymentDelay: 7,           // Days, above this = payment risk
};

// Worker stats thresholds
const WORKER_THRESHOLDS = {
  maxLoad: 5,                   // Above this = overload risk
  minCategoryExperience: 5,     // Below this = low experience risk
  recentNegativeThreshold: 2,   // Above this = recent issues risk
};

// Distance threshold in km
const MAX_SAFE_DISTANCE = 30;

// ═══════════════════════════════════════════════════════════════
// RISK ENGINE IMPLEMENTATION
// ═══════════════════════════════════════════════════════════════

export class RiskEngine implements IRiskEngine {
  // ─── Main Risk Assessment ───────────────────────────────────
  async assessRisk(input: RiskInput): Promise<RiskAssessment> {
    const risks: Risk[] = [];
    const warnings: string[] = [];

    // Assess risks from all sources
    const clientRisks = this.assessClientRisks(input);
    const workerRisks = this.assessWorkerRisks(input);
    const taskRisks = this.assessTaskRisks(input);
    const compatibilityRisks = this.assessCompatibilityRisks(input);

    risks.push(...clientRisks, ...workerRisks, ...taskRisks, ...compatibilityRisks);

    // Calculate overall score (weighted average of risk scores)
    const overallScore = this.calculateOverallScore(risks);

    // Determine risk level
    const level = this.determineRiskLevel(overallScore);

    // Generate mitigations
    const mitigations = this.generateMitigations(risks, input);

    // Generate warnings (human-readable)
    for (const risk of risks) {
      if (risk.score >= 0.5) {
        warnings.push(risk.description);
      }
    }

    // Recommendation: proceed if no critical risks and overall score acceptable
    const hasCriticalRisk = risks.some(r => r.score >= 0.9);
    const proceedRecommendation = !hasCriticalRisk && overallScore < RISK_THRESHOLDS.high;

    // Log for ML training
    await this.logRiskAssessment(input, { overallScore, level, risks });

    return {
      overallScore,
      level,
      risks,
      mitigations,
      warnings,
      proceedRecommendation,
    };
  }

  // ─── Client Risk Assessment ─────────────────────────────────
  private assessClientRisks(input: RiskInput): Risk[] {
    const risks: Risk[] = [];
    const { client } = input;

    // New client risk
    if (client.stats.ordersTotal < CLIENT_THRESHOLDS.newClientOrders) {
      risks.push({
        type: 'new_client',
        score: 0.4 - (client.stats.ordersTotal * 0.1),
        source: 'client',
        description: `New client with only ${client.stats.ordersTotal} previous orders`,
        data: { ordersTotal: client.stats.ordersTotal },
      });
    }

    // Low trust score
    if (client.trustScore < TRUST_THRESHOLDS.low) {
      risks.push({
        type: 'low_trust',
        score: (TRUST_THRESHOLDS.low - client.trustScore) / TRUST_THRESHOLDS.low,
        source: 'client',
        description: `Client has low trust score: ${client.trustScore}`,
        data: { trustScore: client.trustScore },
      });
    }

    // Payment delay history
    if (client.stats.paymentOnTimeRate < CLIENT_THRESHOLDS.lowPaymentRate) {
      const severity = (CLIENT_THRESHOLDS.lowPaymentRate - client.stats.paymentOnTimeRate) / CLIENT_THRESHOLDS.lowPaymentRate;
      risks.push({
        type: 'payment_delay',
        score: severity * 0.8,
        source: 'client',
        description: `Client has ${Math.round(client.stats.paymentOnTimeRate * 100)}% on-time payment rate`,
        data: {
          paymentOnTimeRate: client.stats.paymentOnTimeRate,
          avgPaymentDelay: client.stats.avgPaymentDelay,
        },
      });
    }

    // High average payment delay
    if (client.stats.avgPaymentDelay > CLIENT_THRESHOLDS.maxPaymentDelay) {
      risks.push({
        type: 'payment_delay',
        score: Math.min(0.7, client.stats.avgPaymentDelay / 14),
        source: 'client',
        description: `Client's average payment delay is ${client.stats.avgPaymentDelay} days`,
        data: { avgPaymentDelay: client.stats.avgPaymentDelay },
      });
    }

    // Dispute prone
    const disputeRate = client.stats.ordersTotal > 0
      ? client.stats.disputesInitiated / client.stats.ordersTotal
      : 0;
    if (disputeRate > CLIENT_THRESHOLDS.highDisputeRate) {
      risks.push({
        type: 'dispute_prone',
        score: Math.min(0.8, disputeRate * 2),
        source: 'client',
        description: `Client has initiated disputes on ${Math.round(disputeRate * 100)}% of orders`,
        data: {
          disputeRate,
          disputesInitiated: client.stats.disputesInitiated,
          ordersTotal: client.stats.ordersTotal,
        },
      });
    }

    return risks;
  }

  // ─── Worker Risk Assessment ─────────────────────────────────
  private assessWorkerRisks(input: RiskInput): Risk[] {
    const risks: Risk[] = [];
    const { worker } = input;

    // Worker overload
    if (worker.currentLoad >= WORKER_THRESHOLDS.maxLoad) {
      risks.push({
        type: 'worker_overload',
        score: Math.min(0.8, (worker.currentLoad - WORKER_THRESHOLDS.maxLoad + 1) * 0.2),
        source: 'worker',
        description: `Worker currently has ${worker.currentLoad} active jobs`,
        data: { currentLoad: worker.currentLoad },
      });
    }

    // Low experience in category
    if (worker.categoryExperience < WORKER_THRESHOLDS.minCategoryExperience) {
      risks.push({
        type: 'low_experience',
        score: (WORKER_THRESHOLDS.minCategoryExperience - worker.categoryExperience) * 0.1,
        source: 'worker',
        description: `Worker has only ${worker.categoryExperience} jobs in this category`,
        data: { categoryExperience: worker.categoryExperience },
      });
    }

    // Recent negative reviews
    if (worker.recentNegativeReviews && worker.recentNegativeReviews > WORKER_THRESHOLDS.recentNegativeThreshold) {
      risks.push({
        type: 'recent_issues',
        score: Math.min(0.7, worker.recentNegativeReviews * 0.15),
        source: 'worker',
        description: `Worker has ${worker.recentNegativeReviews} negative reviews in last 30 days`,
        data: { recentNegativeReviews: worker.recentNegativeReviews },
      });
    }

    // Low trust tier (BRONZE is the lowest verified tier)
    if (worker.trustTier === 'BRONZE') {
      risks.push({
        type: 'low_trust',
        score: 0.3,
        source: 'worker',
        description: `Worker is ${worker.trustTier} tier`,
        data: { trustTier: worker.trustTier, trustScore: worker.trustScore },
      });
    }

    // Missing required documents for high-value tasks
    if (input.task.complexity && input.task.complexity > 70) {
      if (!worker.hasInsurance) {
        risks.push({
          type: 'low_trust',
          score: 0.4,
          source: 'worker',
          description: 'Worker has no insurance for high-complexity task',
          data: { hasInsurance: false, complexity: input.task.complexity },
        });
      }
      if (!worker.hasLicense) {
        risks.push({
          type: 'low_trust',
          score: 0.3,
          source: 'worker',
          description: 'Worker has no license for high-complexity task',
          data: { hasLicense: false, complexity: input.task.complexity },
        });
      }
    }

    return risks;
  }

  // ─── Task Risk Assessment ───────────────────────────────────
  private assessTaskRisks(input: RiskInput): Risk[] {
    const risks: Risk[] = [];
    const { task } = input;

    // Vague request (low NLP confidence)
    if (task.confidence < 0.6) {
      risks.push({
        type: 'vague_request',
        score: (0.6 - task.confidence) * 1.5,
        source: 'task',
        description: `Task description has low clarity (${Math.round(task.confidence * 100)}% confidence)`,
        data: { confidence: task.confidence },
      });
    }

    // No photos for physical work
    if (!task.hasPhotos && this.requiresPhotos(task.categoryCode)) {
      risks.push({
        type: 'no_photos',
        score: 0.35,
        source: 'task',
        description: 'No photos provided for task that typically requires visual assessment',
        data: { categoryCode: task.categoryCode },
      });
    }

    // High complexity
    if (task.complexity && task.complexity > 70) {
      risks.push({
        type: 'high_complexity',
        score: (task.complexity - 70) / 60, // 0 at 70, ~0.5 at 100
        source: 'task',
        description: `Task has high complexity score: ${task.complexity}`,
        data: { complexity: task.complexity },
      });
    }

    // Critical urgency with scale
    if (task.urgency === 'CRITICAL' && task.scale !== 'SMALL') {
      risks.push({
        type: 'high_complexity',
        score: 0.5,
        source: 'task',
        description: 'Critical urgency combined with large-scale task',
        data: { urgency: task.urgency, scale: task.scale },
      });
    }

    return risks;
  }

  // ─── Compatibility Risk Assessment ──────────────────────────
  private assessCompatibilityRisks(input: RiskInput): Risk[] {
    const risks: Risk[] = [];
    const { client, worker, taskLocation } = input;

    // Language mismatch
    if (client.language && worker.language && client.language !== worker.language) {
      // Check if either speaks English as common ground
      const hasCommonLanguage = client.language === 'EN' || worker.language === 'EN';
      if (!hasCommonLanguage) {
        risks.push({
          type: 'language_mismatch',
          score: 0.4,
          source: 'compatibility',
          description: `Language mismatch: client speaks ${client.language}, worker speaks ${worker.language}`,
          data: { clientLanguage: client.language, workerLanguage: worker.language },
        });
      }
    }

    // Distance warning
    if (taskLocation && worker.location) {
      const distance = this.calculateDistance(taskLocation, worker.location);
      if (distance > MAX_SAFE_DISTANCE) {
        risks.push({
          type: 'distance_warning',
          score: Math.min(0.6, (distance - MAX_SAFE_DISTANCE) / 50),
          source: 'compatibility',
          description: `Worker is ${Math.round(distance)} km from task location`,
          data: { distance, maxSafe: MAX_SAFE_DISTANCE },
        });
      }
    }

    // Timing conflict (worker overloaded on urgent task)
    if (input.task.urgency === 'CRITICAL' && worker.currentLoad >= 3) {
      risks.push({
        type: 'timing_conflict',
        score: 0.5,
        source: 'compatibility',
        description: 'Worker may not be available immediately for critical task',
        data: { urgency: input.task.urgency, currentLoad: worker.currentLoad },
      });
    }

    return risks;
  }

  // ─── Calculate Task Complexity ──────────────────────────────
  calculateComplexity(task: RiskInput['task']): number {
    let complexity = 30; // Base complexity

    // Urgency adds complexity
    const urgencyScores: Record<string, number> = {
      CRITICAL: 20,
      HIGH: 10,
      MEDIUM: 0,
      LOW: -5,
      SCHEDULED: -10,
    };
    complexity += urgencyScores[task.urgency] || 0;

    // Scale adds complexity
    const scaleScores: Record<string, number> = {
      SMALL: 0,
      MEDIUM: 15,
      LARGE: 30,
      PROJECT: 40,
    };
    complexity += scaleScores[task.scale] || 0;

    // Category-specific complexity
    const complexCategories = ['renovation', 'electrical', 'plumbing'];
    if (complexCategories.some(c => task.categoryCode.includes(c))) {
      complexity += 15;
    }

    // Low confidence adds uncertainty complexity
    if (task.confidence < 0.7) {
      complexity += (0.7 - task.confidence) * 30;
    }

    // No photos adds complexity
    if (!task.hasPhotos) {
      complexity += 10;
    }

    return Math.min(100, Math.max(0, complexity));
  }

  // ─── Generate Mitigations ───────────────────────────────────
  private generateMitigations(risks: Risk[], input: RiskInput): Mitigation[] {
    const mitigations: Mitigation[] = [];

    for (const risk of risks) {
      const mitigation = this.getMitigationForRisk(risk, input);
      if (mitigation) {
        mitigations.push(mitigation);
      }
    }

    return mitigations;
  }

  private getMitigationForRisk(risk: Risk, input: RiskInput): Mitigation | null {
    switch (risk.type) {
      case 'payment_delay':
        return {
          riskType: 'payment_delay',
          action: 'require_prepayment',
          description: 'Require partial or full prepayment before starting work',
          params: { prepaymentPercent: risk.score > 0.5 ? 100 : 50 },
          automated: true,
        };

      case 'dispute_prone':
        return {
          riskType: 'dispute_prone',
          action: 'detailed_documentation',
          description: 'Require detailed photo documentation at each stage',
          params: { requiredPhotos: ['before', 'during', 'after'] },
          automated: true,
        };

      case 'new_client':
        return {
          riskType: 'new_client',
          action: 'limit_task_value',
          description: 'Limit maximum task value for new clients',
          params: { maxValue: 500 },
          automated: true,
        };

      case 'low_trust':
        if (risk.source === 'client') {
          return {
            riskType: 'low_trust',
            action: 'enhanced_verification',
            description: 'Require additional identity verification',
            params: { verifyPhone: true, verifyId: true },
            automated: false,
          };
        } else {
          return {
            riskType: 'low_trust',
            action: 'supervisor_review',
            description: 'Flag for supervisor review before assignment',
            params: { requireApproval: true },
            automated: false,
          };
        }

      case 'worker_overload':
        return {
          riskType: 'worker_overload',
          action: 'delay_assignment',
          description: 'Delay assignment until worker load decreases',
          params: { waitHours: 24 },
          automated: true,
        };

      case 'low_experience':
        return {
          riskType: 'low_experience',
          action: 'mentor_assignment',
          description: 'Consider pairing with experienced worker for guidance',
          params: { suggestMentor: true },
          automated: false,
        };

      case 'recent_issues':
        return {
          riskType: 'recent_issues',
          action: 'quality_check',
          description: 'Schedule quality check during or after work',
          params: { checkType: 'callback' },
          automated: true,
        };

      case 'vague_request':
        return {
          riskType: 'vague_request',
          action: 'clarification_call',
          description: 'Require phone clarification before starting',
          params: { requiredFields: ['scope', 'expectations', 'budget'] },
          automated: false,
        };

      case 'no_photos':
        return {
          riskType: 'no_photos',
          action: 'request_photos',
          description: 'Request photos before providing final quote',
          params: { minPhotos: 2 },
          automated: true,
        };

      case 'high_complexity':
        return {
          riskType: 'high_complexity',
          action: 'site_assessment',
          description: 'Recommend preliminary site visit for accurate assessment',
          params: { assessmentFee: true },
          automated: false,
        };

      case 'language_mismatch':
        return {
          riskType: 'language_mismatch',
          action: 'translation_support',
          description: 'Enable in-app translation for messages',
          params: { enableTranslation: true },
          automated: true,
        };

      case 'distance_warning':
        return {
          riskType: 'distance_warning',
          action: 'travel_fee',
          description: 'Add travel fee to cover additional distance',
          params: { feePerKm: 3 },
          automated: true,
        };

      case 'timing_conflict':
        return {
          riskType: 'timing_conflict',
          action: 'availability_confirmation',
          description: 'Require explicit availability confirmation from worker',
          params: { confirmBefore: true, timeoutMinutes: 15 },
          automated: true,
        };

      default:
        return null;
    }
  }

  // ─── Helper Methods ─────────────────────────────────────────

  private calculateOverallScore(risks: Risk[]): number {
    if (risks.length === 0) return 0;

    // Weighted by source (task and compatibility risks weighted higher)
    const sourceWeights: Record<RiskSource, number> = {
      client: 1.0,
      worker: 1.0,
      task: 1.2,
      compatibility: 1.1,
    };

    let weightedSum = 0;
    let weightSum = 0;

    for (const risk of risks) {
      const weight = sourceWeights[risk.source] || 1.0;
      weightedSum += risk.score * weight;
      weightSum += weight;
    }

    // Average with max contribution (don't let many small risks inflate score too much)
    const avgScore = weightedSum / weightSum;
    const maxRisk = Math.max(...risks.map(r => r.score));

    // Overall = 60% max risk + 40% weighted average
    return maxRisk * 0.6 + avgScore * 0.4;
  }

  private determineRiskLevel(score: number): 'low' | 'medium' | 'high' | 'critical' {
    if (score >= RISK_THRESHOLDS.high) return 'critical';
    if (score >= RISK_THRESHOLDS.medium) return 'high';
    if (score >= RISK_THRESHOLDS.low) return 'medium';
    return 'low';
  }

  private requiresPhotos(categoryCode: string): boolean {
    const photoRequiredCategories = [
      'plumbing',
      'electrical',
      'ac',
      'appliances',
      'renovation',
      'painting',
    ];
    return photoRequiredCategories.some(c => categoryCode.includes(c));
  }

  private calculateDistance(p1: { lat: number; lng: number }, p2: { lat: number; lng: number }): number {
    const R = 6371; // Earth's radius in km
    const dLat = this.toRad(p2.lat - p1.lat);
    const dLng = this.toRad(p2.lng - p1.lng);
    const a =
      Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(this.toRad(p1.lat)) *
        Math.cos(this.toRad(p2.lat)) *
        Math.sin(dLng / 2) *
        Math.sin(dLng / 2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return R * c;
  }

  private toRad(deg: number): number {
    return deg * (Math.PI / 180);
  }

  // ─── ML Event Logging ───────────────────────────────────────
  private async logRiskAssessment(
    input: RiskInput,
    result: Pick<RiskAssessment, 'overallScore' | 'level' | 'risks'>
  ): Promise<void> {
    try {
      await db.mLEvent.create({
        data: {
          eventType: 'MATCH_OUTCOME', // Reusing for risk logging
          data: {
            type: 'risk_assessment',
            clientId: input.client.id,
            workerId: input.worker.id,
            categoryCode: input.task.categoryCode,
            overallScore: result.overallScore,
            level: result.level,
            riskTypes: result.risks.map(r => r.type),
            riskScores: result.risks.map(r => ({ type: r.type, score: r.score })),
            timestamp: new Date().toISOString(),
          },
        },
      });
    } catch (error) {
      console.error('Failed to log risk assessment:', error);
    }
  }
}

// ═══════════════════════════════════════════════════════════════
// SINGLETON EXPORT
// ═══════════════════════════════════════════════════════════════

export const riskEngine = new RiskEngine();
