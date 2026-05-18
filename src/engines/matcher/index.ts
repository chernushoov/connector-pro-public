// ═══════════════════════════════════════════════════════════════
// CONNECTOR 2036 — MATCHER ENGINE
// AI-powered 10-factor matching с predict score
// ═══════════════════════════════════════════════════════════════

import type {
  IMatcherEngine,
  MatchInput,
  MatchResult,
  MatchRequirements,
  MatchCandidate,
  MatchFactor,
  MatchWeights,
  InteractionHistory,
  WorkerStats,
  GeoPoint,
} from '../types';
import type { ClientType, TrustTier, Worker } from '@prisma/client';
import { db } from '@/lib/db';
import {
  DEFAULT_MATCH_WEIGHTS,
  CLIENT_TYPE_WEIGHT_ADJUSTMENTS,
} from '../types';

// ═══════════════════════════════════════════════════════════════
// TYPES
// ═══════════════════════════════════════════════════════════════

interface ScoredCandidate {
  worker: Worker;
  factors: MatchFactor[];
  matchScore: number;
  history?: InteractionHistory;
}

interface ScoredCandidateWithPrediction extends ScoredCandidate {
  predictScore: number;
  features: Record<string, number>;
}

interface MatchContext {
  timestamp: Date;
  complexity: number;
}

// ═══════════════════════════════════════════════════════════════
// MATCHER ENGINE IMPLEMENTATION
// ═══════════════════════════════════════════════════════════════

export class MatcherEngine implements IMatcherEngine {
  private weightsStore: Map<ClientType, MatchWeights> = new Map();

  constructor() {
    // Initialize weights for each client type
    for (const clientType of Object.keys(CLIENT_TYPE_WEIGHT_ADJUSTMENTS) as ClientType[]) {
      const adjustments = CLIENT_TYPE_WEIGHT_ADJUSTMENTS[clientType];
      this.weightsStore.set(clientType, {
        ...DEFAULT_MATCH_WEIGHTS,
        ...adjustments,
      });
    }
  }

  // ─── Main Matching Function ───────────────────────────────────
  async findMatch(input: MatchInput): Promise<MatchResult> {
    const { task, client, context } = input;

    const matchContext: MatchContext = {
      timestamp: context?.timestamp || new Date(),
      complexity: this.calculateComplexity(task),
    };

    // Step 1: Build requirements
    const requirements = this.buildRequirements(task, client);

    // Step 2: Filter candidates (hard filters)
    const candidates = await this.filterCandidates(requirements);

    if (candidates.length === 0) {
      return {
        success: false,
        reason: 'no_candidates',
        relaxedRequirements: this.suggestRelaxation(requirements),
      };
    }

    // Step 3: Score each candidate
    const scored = await Promise.all(
      candidates.map(worker =>
        this.scoreCandidate(worker, task, client, matchContext)
      )
    );

    // Step 4: Sort by score
    const ranked = scored.sort((a, b) => b.matchScore - a.matchScore);

    // Step 5: Calculate predict score for top candidates
    const topN = ranked.slice(0, 5);
    const withPredictions = await Promise.all(
      topN.map(candidate =>
        this.addPredictScore(candidate, task, client, matchContext)
      )
    );

    // Step 6: Select best (considering both match and predict)
    const best = this.selectBest(withPredictions);

    // Step 7: Generate explanation
    const explanation = this.generateExplanation(best, task);

    // Step 8: Identify warnings
    const warnings = this.identifyWarnings(best.worker, client, task);

    // Step 9: Log ML event
    await this.logMatchEvent(input, best, withPredictions);

    return {
      success: true,
      recommended: best.worker.id,
      matchScore: best.matchScore,
      predictScore: best.predictScore,
      explanation,
      warnings,
      alternatives: withPredictions.slice(1, 4).map(c => ({
        workerId: c.worker.id,
        matchScore: c.matchScore,
        predictScore: c.predictScore,
      })),
    };
  }

  // ─── Build Requirements ───────────────────────────────────────
  private buildRequirements(
    task: MatchInput['task'],
    client: MatchInput['client']
  ): MatchRequirements {
    const complexity = this.calculateComplexity(task);

    // Base requirements
    const requirements: MatchRequirements = {
      categories: [task.categoryCode],
      subcategories: task.subcategoryCode ? [task.subcategoryCode] : undefined,
      location: task.location,
      maxDistance: 30, // km, default
      minTrustScore: 70,
      minTotalOrders: 5,
      minCategoryExperience: 3,
      availability: task.preferredDate
        ? { date: task.preferredDate, slot: task.preferredTimeSlot }
        : { asap: true },
      requiredDocuments: [],
      requiredCapabilities: [],
      languagePreference: client.language,
    };

    // Adjust by complexity
    if (complexity > 60) {
      requirements.minTrustScore = 85;
      requirements.minTotalOrders = 50;
      requirements.minCategoryExperience = 25;
    } else if (complexity > 40) {
      requirements.minTrustScore = 75;
      requirements.minTotalOrders = 20;
      requirements.minCategoryExperience = 10;
    }

    // Adjust by client type
    switch (client.clientType) {
      case 'CONTRACTOR':
        requirements.requiredCapabilities.push('works_with_contractors');
        requirements.requiredCapabilities.push('accepts_delayed_payment');
        break;

      case 'BUSINESS':
        requirements.requiredCapabilities.push('works_with_business');
        requirements.requiredCapabilities.push('can_issue_invoice');
        requirements.minTrustScore = Math.max(requirements.minTrustScore, 80);
        break;

      case 'ENTERPRISE':
        requirements.requiredCapabilities.push('works_with_enterprise');
        requirements.requiredDocuments.push('license');
        requirements.requiredDocuments.push('insurance');
        requirements.requiredCapabilities.push('can_issue_invoice');
        requirements.minTrustScore = 90;

        if (client.requirements?.minInsuranceAmount) {
          requirements.minInsuranceAmount = client.requirements.minInsuranceAmount;
        }
        break;
    }

    // Adjust by urgency
    if (task.urgency === 'CRITICAL' || task.urgency === 'HIGH') {
      requirements.requiredCapabilities.push('accepts_urgent');
    }

    return requirements;
  }

  // ─── Filter Candidates ────────────────────────────────────────
  private async filterCandidates(req: MatchRequirements): Promise<Worker[]> {
    // Build Prisma query
    const workers = await db.worker.findMany({
      where: {
        status: 'IDLE', // Only available workers
        trustScore: { gte: req.minTrustScore },
        // Category filter via skills (legacy field)
        skills: { hasSome: req.categories },
      },
      take: 100, // Limit for performance
    });

    // Additional programmatic filters
    return workers.filter(worker => {
      // Check capabilities
      for (const cap of req.requiredCapabilities) {
        if (!this.hasCapability(worker, cap)) return false;
      }

      // Check documents
      for (const doc of req.requiredDocuments) {
        if (!this.hasDocument(worker, doc)) return false;
      }

      // Check distance (if worker has location)
      if (worker.currentLat && worker.currentLng) {
        const distance = this.calculateDistance(
          { lat: worker.currentLat, lng: worker.currentLng },
          req.location
        );
        if (distance > req.maxDistance) return false;
      }

      // Check insurance amount
      if (req.minInsuranceAmount) {
        if (!worker.hasInsurance || (worker.insuranceAmount || 0) < req.minInsuranceAmount) {
          return false;
        }
      }

      return true;
    });
  }

  // ─── Score a Single Candidate ─────────────────────────────────
  private async scoreCandidate(
    worker: Worker,
    task: MatchInput['task'],
    client: MatchInput['client'],
    context: MatchContext
  ): Promise<ScoredCandidate> {
    // Get weights for this client type
    const weights = this.getWeights(client.clientType);

    const factors: MatchFactor[] = [];
    let totalScore = 0;

    // Factor 1: Trust Score (0.15)
    const trustScore = (worker.trustScore || 70) / 100;
    factors.push({
      name: 'trust_score',
      value: trustScore,
      weight: weights.trustScore,
      contribution: trustScore * weights.trustScore,
      description: 'Worker overall trust score',
    });
    totalScore += trustScore * weights.trustScore;

    // Factor 2: Category Experience (0.15)
    const workerStats = worker.stats as WorkerStats | null;
    const categoryStats = workerStats?.byCategory?.[task.categoryCode];
    const categoryExp = categoryStats
      ? Math.min((categoryStats.ordersCompleted || 0) / 100, 1)
      : 0;
    factors.push({
      name: 'category_experience',
      value: categoryExp,
      weight: weights.categoryExperience,
      contribution: categoryExp * weights.categoryExperience,
      rawValue: categoryStats?.ordersCompleted || 0,
      description: 'Experience in this category',
    });
    totalScore += categoryExp * weights.categoryExperience;

    // Factor 3: Category Success Rate (0.15)
    const categorySuccess = categoryStats?.avgRating
      ? categoryStats.avgRating / 5
      : 0.7;
    factors.push({
      name: 'category_success',
      value: categorySuccess,
      weight: weights.categorySuccess,
      contribution: categorySuccess * weights.categorySuccess,
      rawValue: categoryStats?.avgRating,
      description: 'Success rate in this category',
    });
    totalScore += categorySuccess * weights.categorySuccess;

    // Factor 4: Client Type Experience (0.10)
    const clientTypeStats = workerStats?.byClientType?.[client.clientType];
    const clientTypeExp = clientTypeStats
      ? Math.min((clientTypeStats.ordersCompleted || 0) / 50, 1)
      : 0;
    factors.push({
      name: 'client_type_experience',
      value: clientTypeExp,
      weight: weights.clientTypeExperience,
      contribution: clientTypeExp * weights.clientTypeExperience,
      rawValue: clientTypeStats?.ordersCompleted || 0,
      description: `Experience with ${client.clientType} clients`,
    });
    totalScore += clientTypeExp * weights.clientTypeExperience;

    // Factor 5: Client Type Success Rate (0.10)
    const clientTypeSuccess = clientTypeStats?.avgRating
      ? clientTypeStats.avgRating / 5
      : 0.7;
    factors.push({
      name: 'client_type_success',
      value: clientTypeSuccess,
      weight: weights.clientTypeSuccess,
      contribution: clientTypeSuccess * weights.clientTypeSuccess,
      description: `Success rate with ${client.clientType} clients`,
    });
    totalScore += clientTypeSuccess * weights.clientTypeSuccess;

    // Factor 6: Distance (0.10)
    let distance = 0;
    let distanceScore = 0.5; // Default if no location
    if (worker.currentLat && worker.currentLng) {
      distance = this.calculateDistance(
        { lat: worker.currentLat, lng: worker.currentLng },
        task.location
      );
      distanceScore = Math.max(0, 1 - distance / 50); // 0 at 50km
    }
    factors.push({
      name: 'distance',
      value: distanceScore,
      weight: weights.distance,
      contribution: distanceScore * weights.distance,
      rawValue: distance,
      description: `Distance: ${distance.toFixed(1)} km`,
    });
    totalScore += distanceScore * weights.distance;

    // Factor 7: Availability Match (0.10)
    const availabilityScore = this.scoreAvailability(worker, task.preferredDate);
    factors.push({
      name: 'availability',
      value: availabilityScore,
      weight: weights.availability,
      contribution: availabilityScore * weights.availability,
      description: 'Schedule availability match',
    });
    totalScore += availabilityScore * weights.availability;

    // Factor 8: Previous Interaction (0.05)
    const history = await this.getInteractionHistory(worker.id, client.id);
    const historyScore = history.exists
      ? ((history.avgRating || 3) / 5) * (history.count! > 3 ? 1 : 0.8)
      : 0.5; // Neutral if no history
    factors.push({
      name: 'previous_interaction',
      value: historyScore,
      weight: weights.previousInteraction,
      contribution: historyScore * weights.previousInteraction,
      rawValue: history.count,
      description: history.exists
        ? `${history.count} previous jobs, avg rating ${history.avgRating?.toFixed(1)}`
        : 'No previous interaction',
    });
    totalScore += historyScore * weights.previousInteraction;

    // Factor 9: Current Load (0.05)
    const currentLoad = worker.currentLoad || 0;
    const loadScore = Math.max(0, 1 - currentLoad / 5);
    factors.push({
      name: 'current_load',
      value: loadScore,
      weight: weights.currentLoad,
      contribution: loadScore * weights.currentLoad,
      rawValue: currentLoad,
      description: `Current load: ${currentLoad} active tasks`,
    });
    totalScore += loadScore * weights.currentLoad;

    // Factor 10: Response Rate (0.05)
    const avgResponseTime = workerStats?.total?.avgResponseTime || 600;
    const responseRate = avgResponseTime < 300
      ? 1
      : Math.max(0, 1 - (avgResponseTime - 300) / 1200);
    factors.push({
      name: 'response_rate',
      value: responseRate,
      weight: weights.responseRate,
      contribution: responseRate * weights.responseRate,
      rawValue: avgResponseTime,
      description: `Avg response: ${Math.round(avgResponseTime / 60)} min`,
    });
    totalScore += responseRate * weights.responseRate;

    return {
      worker,
      factors,
      matchScore: Math.round(totalScore * 100), // Normalize to 0-100
      history,
    };
  }

  // ─── Add Predict Score ────────────────────────────────────────
  private async addPredictScore(
    candidate: ScoredCandidate,
    task: MatchInput['task'],
    client: MatchInput['client'],
    context: MatchContext
  ): Promise<ScoredCandidateWithPrediction> {
    // Build feature vector
    const features = this.buildFeatureVector(candidate, task, client, context);

    // Get prediction (heuristic for now, ML model in future)
    const predictScore = this.heuristicPredict(candidate, task, client, context);

    return {
      ...candidate,
      predictScore,
      features,
    };
  }

  // ─── Build Feature Vector (for ML) ────────────────────────────
  private buildFeatureVector(
    candidate: ScoredCandidate,
    task: MatchInput['task'],
    client: MatchInput['client'],
    context: MatchContext
  ): Record<string, number> {
    const { worker } = candidate;
    const workerStats = worker.stats as WorkerStats | null;
    const categoryStats = workerStats?.byCategory?.[task.categoryCode];
    const clientTypeStats = workerStats?.byClientType?.[client.clientType];

    return {
      // Task features
      task_complexity: context.complexity / 100,
      task_urgency: this.urgencyToNumber(task.urgency),
      task_scale: this.scaleToNumber(task.scale),

      // Client features
      client_type: this.clientTypeToNumber(client.clientType),
      client_trust: client.trustScore / 100,
      client_orders: Math.min((client.stats?.ordersTotal || 0) / 100, 1),
      client_disputes: Math.min((client.stats?.disputesInitiated || 0) / 10, 1),
      client_payment_rate: client.stats?.paymentOnTimeRate || 0.8,

      // Worker features
      worker_trust: (worker.trustScore || 70) / 100,
      worker_total_orders: Math.min((workerStats?.total?.ordersCompleted || 0) / 100, 1),
      worker_category_orders: Math.min((categoryStats?.ordersCompleted || 0) / 50, 1),
      worker_category_rating: (categoryStats?.avgRating || 3) / 5,
      worker_client_type_orders: Math.min((clientTypeStats?.ordersCompleted || 0) / 30, 1),
      worker_current_load: (worker.currentLoad || 0) / 5,

      // Match features
      match_score: candidate.matchScore / 100,
      has_previous_interaction: candidate.history?.exists ? 1 : 0,
      previous_rating: (candidate.history?.avgRating || 3) / 5,

      // Context features
      hour_of_day: context.timestamp.getHours() / 24,
      day_of_week: context.timestamp.getDay() / 7,
      is_weekend: context.timestamp.getDay() === 0 || context.timestamp.getDay() === 6 ? 1 : 0,
    };
  }

  // ─── Heuristic Predict (before ML model) ──────────────────────
  private heuristicPredict(
    candidate: ScoredCandidate,
    task: MatchInput['task'],
    client: MatchInput['client'],
    context: MatchContext
  ): number {
    const { worker } = candidate;
    const workerStats = worker.stats as WorkerStats | null;
    const categoryStats = workerStats?.byCategory?.[task.categoryCode];
    const clientTypeStats = workerStats?.byClientType?.[client.clientType];

    // Base: category success rate
    let predict = categoryStats
      ? (categoryStats.ordersCompleted || 0) / ((categoryStats.ordersCompleted || 0) + 1)
      : 0.7;

    // Adjust by client type success
    if (clientTypeStats && (clientTypeStats.ordersCompleted || 0) > 5) {
      const clientTypeSuccess =
        (clientTypeStats.ordersCompleted || 0) /
        ((clientTypeStats.ordersCompleted || 0) + (clientTypeStats.disputesTotal || 0) + 1);
      predict = predict * 0.6 + clientTypeSuccess * 0.4;
    }

    // Adjust by complexity
    predict *= 1 - context.complexity / 200; // -0.5 at complexity 100

    // Adjust by client risk
    if ((client.stats?.disputesInitiated || 0) / Math.max(client.stats?.ordersTotal || 1, 1) > 0.1) {
      predict *= 0.9;
    }

    // Adjust by payment risk (for contractors)
    if (client.clientType === 'CONTRACTOR' && (client.stats?.paymentOnTimeRate || 1) < 0.8) {
      predict *= 0.95;
    }

    // Boost if previous positive interaction
    if (candidate.history?.exists && (candidate.history.avgRating || 3) >= 4) {
      predict = Math.min(0.99, predict * 1.1);
    }

    return Math.max(0.1, Math.min(0.99, predict));
  }

  // ─── Select Best Candidate ────────────────────────────────────
  private selectBest(
    candidates: ScoredCandidateWithPrediction[]
  ): ScoredCandidateWithPrediction {
    // Combine match score and predict score
    // Weight: 60% match, 40% predict
    const scored = candidates.map(c => ({
      candidate: c,
      combinedScore: c.matchScore * 0.6 + c.predictScore * 100 * 0.4,
    }));

    scored.sort((a, b) => b.combinedScore - a.combinedScore);
    return scored[0].candidate;
  }

  // ─── Generate Explanation ─────────────────────────────────────
  private generateExplanation(
    candidate: ScoredCandidateWithPrediction,
    task: MatchInput['task']
  ): string {
    const topFactors = [...candidate.factors]
      .sort((a, b) => b.contribution - a.contribution)
      .slice(0, 3);

    const factorDescriptions = topFactors.map(f => {
      const percentage = Math.round(f.value * 100);
      return `${f.name.replace(/_/g, ' ')}: ${percentage}%`;
    });

    return `Matched with ${Math.round(candidate.matchScore)}% score. ` +
      `Top factors: ${factorDescriptions.join(', ')}. ` +
      `Success probability: ${Math.round(candidate.predictScore * 100)}%.`;
  }

  // ─── Identify Warnings ────────────────────────────────────────
  private identifyWarnings(
    worker: Worker,
    client: MatchInput['client'],
    task: MatchInput['task']
  ): string[] {
    const warnings: string[] = [];

    // Low trust score
    if ((worker.trustScore || 70) < 70) {
      warnings.push('Worker has below-average trust score');
    }

    // High current load
    if ((worker.currentLoad || 0) >= 3) {
      warnings.push('Worker has high current workload');
    }

    // New worker
    const workerStats = worker.stats as WorkerStats | null;
    if ((workerStats?.total?.ordersCompleted || 0) < 10) {
      warnings.push('Worker is relatively new on the platform');
    }

    // Limited category experience
    const categoryStats = workerStats?.byCategory?.[task.categoryCode];
    if (!categoryStats || (categoryStats.ordersCompleted || 0) < 5) {
      warnings.push('Limited experience in this category');
    }

    // Language mismatch (if relevant)
    if (client.language && worker.language !== client.language) {
      warnings.push(`Language mismatch: worker speaks ${worker.language}`);
    }

    // No insurance for enterprise
    if (client.clientType === 'ENTERPRISE' && !worker.hasInsurance) {
      warnings.push('Worker does not have insurance');
    }

    return warnings;
  }

  // ─── Log ML Event ─────────────────────────────────────────────
  private async logMatchEvent(
    input: MatchInput,
    selected: ScoredCandidateWithPrediction,
    alternatives: ScoredCandidateWithPrediction[]
  ): Promise<void> {
    try {
      await db.mLEvent.create({
        data: {
          eventType: 'TASK_MATCHING_COMPLETED',
          taskId: input.taskId,
          workerId: selected.worker.id,
          clientId: input.client.id,
          data: JSON.parse(JSON.stringify({
            matchScore: selected.matchScore,
            predictScore: selected.predictScore,
            factors: selected.factors,
            alternativesCount: alternatives.length,
          })),
          features: selected.features,
        },
      });
    } catch (error) {
      console.error('Failed to log match event:', error);
    }
  }

  // ═══════════════════════════════════════════════════════════════
  // HELPER METHODS
  // ═══════════════════════════════════════════════════════════════

  getWeights(clientType: ClientType): MatchWeights {
    return this.weightsStore.get(clientType) || DEFAULT_MATCH_WEIGHTS;
  }

  async updateWeights(newWeights: Partial<MatchWeights>): Promise<void> {
    // Update default weights
    for (const [clientType, weights] of this.weightsStore) {
      this.weightsStore.set(clientType, { ...weights, ...newWeights });
    }
  }

  private calculateComplexity(task: MatchInput['task']): number {
    let complexity = 20; // Base

    // Urgency
    if (task.urgency === 'CRITICAL') complexity += 30;
    else if (task.urgency === 'HIGH') complexity += 20;
    else if (task.urgency === 'MEDIUM') complexity += 10;

    // Scale
    if (task.scale === 'PROJECT') complexity += 30;
    else if (task.scale === 'LARGE') complexity += 20;
    else if (task.scale === 'MEDIUM') complexity += 10;

    // Special requirements
    complexity += (task.specialRequirements?.length || 0) * 5;

    return Math.min(100, complexity);
  }

  private hasCapability(worker: Worker, capability: string): boolean {
    switch (capability) {
      case 'works_with_contractors':
        return worker.worksWithContractors === true;
      case 'works_with_business':
        return worker.worksWithBusiness === true;
      case 'works_with_enterprise':
        return worker.worksWithEnterprise === true;
      case 'can_issue_invoice':
        return worker.canIssueInvoice === true;
      case 'accepts_delayed_payment':
        return worker.acceptsDelayedPayment === true;
      case 'accepts_urgent':
        return worker.acceptsUrgent === true;
      default:
        return true;
    }
  }

  private hasDocument(worker: Worker, doc: string): boolean {
    switch (doc) {
      case 'license':
        return !!worker.licenseNumber;
      case 'insurance':
        return worker.hasInsurance === true;
      default:
        return true;
    }
  }

  private calculateDistance(point1: GeoPoint, point2: GeoPoint): number {
    const R = 6371; // Earth's radius in km
    const dLat = this.toRad(point2.lat - point1.lat);
    const dLon = this.toRad(point2.lng - point1.lng);
    const lat1 = this.toRad(point1.lat);
    const lat2 = this.toRad(point2.lat);

    const a =
      Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.sin(dLon / 2) * Math.sin(dLon / 2) * Math.cos(lat1) * Math.cos(lat2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return R * c;
  }

  private toRad(deg: number): number {
    return deg * (Math.PI / 180);
  }

  private scoreAvailability(worker: Worker, preferredDate?: Date): number {
    if (!preferredDate) {
      // ASAP - check if worker is online
      return worker.isOnline ? 1 : 0.5;
    }

    // Check schedule (simplified)
    const schedule = worker.schedule as Record<string, { available: boolean }> | null;
    if (!schedule) return 0.5;

    const dayName = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'][
      preferredDate.getDay()
    ];
    const daySchedule = schedule[dayName];

    return daySchedule?.available ? 1 : 0.3;
  }

  private async getInteractionHistory(
    workerId: string,
    clientId: string
  ): Promise<InteractionHistory> {
    try {
      const previousMatches = await db.match.findMany({
        where: {
          workerId,
          employerId: clientId,
          state: { in: ['SETTLED', 'ARCHIVED'] },
        },
        include: {
          job: true,
        },
        take: 10,
        orderBy: { createdAt: 'desc' },
      });

      if (previousMatches.length === 0) {
        return { exists: false };
      }

      // Get reviews
      const reviews = await db.review.findMany({
        where: {
          authorId: clientId,
          targetId: workerId,
        },
      });

      const avgRating = reviews.length > 0
        ? reviews.reduce((sum, r) => sum + r.rating, 0) / reviews.length
        : 4; // Default if no reviews

      return {
        exists: true,
        count: previousMatches.length,
        avgRating,
        lastInteraction: previousMatches[0].createdAt,
      };
    } catch (error) {
      console.error('Failed to get interaction history:', error);
      return { exists: false };
    }
  }

  private suggestRelaxation(req: MatchRequirements): Partial<MatchRequirements> {
    return {
      maxDistance: req.maxDistance * 1.5,
      minTrustScore: Math.max(50, req.minTrustScore - 15),
      minTotalOrders: Math.max(0, req.minTotalOrders - 5),
      minCategoryExperience: Math.max(0, req.minCategoryExperience - 3),
    };
  }

  // ─── Encoding helpers for ML features ─────────────────────────
  private urgencyToNumber(urgency: string): number {
    const map: Record<string, number> = {
      CRITICAL: 1.0,
      HIGH: 0.75,
      MEDIUM: 0.5,
      LOW: 0.25,
      SCHEDULED: 0.1,
    };
    return map[urgency] || 0.5;
  }

  private scaleToNumber(scale: string): number {
    const map: Record<string, number> = {
      SMALL: 0.25,
      MEDIUM: 0.5,
      LARGE: 0.75,
      PROJECT: 1.0,
    };
    return map[scale] || 0.25;
  }

  private clientTypeToNumber(clientType: ClientType): number {
    const map: Record<ClientType, number> = {
      PRIVATE: 0.1,
      LANDLORD: 0.3,
      CONTRACTOR: 0.5,
      BUSINESS: 0.6,
      MANAGEMENT: 0.8,
      ENTERPRISE: 1.0,
    };
    return map[clientType] || 0.5;
  }
}

// ═══════════════════════════════════════════════════════════════
// SINGLETON EXPORT
// ═══════════════════════════════════════════════════════════════

export const matcherEngine = new MatcherEngine();
