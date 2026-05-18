// ═══════════════════════════════════════════════════════════════
// CONNECTOR 2036 — ML PIPELINE
// Feature extraction, training data collection, and prediction
// ═══════════════════════════════════════════════════════════════

import type {
  MLFeatureVector,
  MLLabels,
  TrainingExample,
  MatchInput,
  MatchCandidate,
  ClientStats,
  WorkerStats,
} from '../types';
import type { ClientType, UrgencyLevel, TaskScale } from '@prisma/client';
import { db } from '@/lib/db';

// ═══════════════════════════════════════════════════════════════
// FEATURE ENCODING MAPS
// ═══════════════════════════════════════════════════════════════

const CLIENT_TYPE_ENCODING: Record<ClientType, number> = {
  PRIVATE: 0,
  LANDLORD: 1,
  CONTRACTOR: 2,
  BUSINESS: 3,
  MANAGEMENT: 4,
  ENTERPRISE: 5,
};

const URGENCY_ENCODING: Record<UrgencyLevel, number> = {
  LOW: 0,
  SCHEDULED: 1,
  MEDIUM: 2,
  HIGH: 3,
  CRITICAL: 4,
};

const SCALE_ENCODING: Record<TaskScale, number> = {
  SMALL: 0,
  MEDIUM: 1,
  LARGE: 2,
  PROJECT: 3,
};

// ═══════════════════════════════════════════════════════════════
// ML PIPELINE IMPLEMENTATION
// ═══════════════════════════════════════════════════════════════

export class MLPipeline {
  private categoryEncodings: Map<string, number> = new Map();
  private subcategoryEncodings: Map<string, number> = new Map();

  constructor() {
    this.initializeEncodings();
  }

  // ─── Initialize Category Encodings ──────────────────────────
  private async initializeEncodings(): Promise<void> {
    try {
      const categories = await db.category.findMany({
        select: { code: true },
        orderBy: { code: 'asc' },
      });
      categories.forEach((cat, idx) => {
        this.categoryEncodings.set(cat.code, idx);
      });

      const subcategories = await db.subcategory.findMany({
        select: { code: true },
        orderBy: { code: 'asc' },
      });
      subcategories.forEach((sub, idx) => {
        this.subcategoryEncodings.set(sub.code, idx);
      });
    } catch (error) {
      // Use default encodings if DB unavailable
      const defaultCategories = [
        'plumbing', 'electrical', 'ac', 'locksmith', 'appliances',
        'cleaning', 'moving', 'handyman', 'painting', 'renovation'
      ];
      defaultCategories.forEach((code, idx) => {
        this.categoryEncodings.set(code, idx);
      });
    }
  }

  // ─── Extract Features from Match Input ──────────────────────
  extractFeatures(
    input: MatchInput,
    candidate: MatchCandidate,
    workerStats: WorkerStats,
    distance: number,
    price: number,
    wasFirstRecommendation: boolean
  ): MLFeatureVector {
    const now = input.context?.timestamp || new Date();

    return {
      // Task features
      task_category: this.categoryEncodings.get(input.task.categoryCode) || 0,
      task_subcategory: this.subcategoryEncodings.get(input.task.subcategoryCode || '') || 0,
      task_complexity: this.calculateComplexity(input),
      task_urgency: URGENCY_ENCODING[input.task.urgency] || 2,
      task_scale: SCALE_ENCODING[input.task.scale] || 0,
      task_price: price,

      // Client features
      client_type: CLIENT_TYPE_ENCODING[input.client.clientType] || 0,
      client_trust: input.client.trustScore / 100,
      client_orders: Math.log1p(input.client.stats.ordersTotal),
      client_disputes: input.client.stats.disputesTotal / Math.max(1, input.client.stats.ordersTotal),
      client_payment_rate: input.client.stats.paymentOnTimeRate,

      // Worker features
      worker_trust: workerStats.total.avgRating / 5,
      worker_total_orders: Math.log1p(workerStats.total.ordersTotal),
      worker_category_orders: Math.log1p(
        workerStats.byCategory[input.task.categoryCode]?.ordersTotal || 0
      ),
      worker_category_rating: (
        workerStats.byCategory[input.task.categoryCode]?.avgRating || workerStats.total.avgRating
      ) / 5,
      worker_client_type_orders: Math.log1p(
        workerStats.byClientType[input.client.clientType]?.ordersTotal || 0
      ),

      // Match features
      match_score: candidate.matchScore / 100,
      predict_score: candidate.predictScore,
      distance: Math.min(distance / 50, 1), // Normalize to 50km max
      was_first_recommendation: wasFirstRecommendation ? 1 : 0,

      // Context features
      hour_of_day: now.getHours() / 24,
      day_of_week: now.getDay() / 7,
      is_weekend: (now.getDay() === 5 || now.getDay() === 6) ? 1 : 0,
    };
  }

  // ─── Calculate Complexity Score ─────────────────────────────
  private calculateComplexity(input: MatchInput): number {
    let complexity = 0.3; // Base

    // Urgency factor
    complexity += URGENCY_ENCODING[input.task.urgency] * 0.05;

    // Scale factor
    complexity += SCALE_ENCODING[input.task.scale] * 0.1;

    // Special requirements
    if (input.task.specialRequirements?.length) {
      complexity += Math.min(0.2, input.task.specialRequirements.length * 0.05);
    }

    return Math.min(1, complexity);
  }

  // ─── Build Training Example from Completed Match ────────────
  async buildTrainingExample(
    matchId: string,
    features: MLFeatureVector
  ): Promise<TrainingExample | null> {
    try {
      const match = await db.match.findUnique({
        where: { id: matchId },
        include: {
          job: true,
          worker: true,
        },
      });

      if (!match || match.state !== 'SETTLED') {
        return null;
      }

      // Extract labels from completed match
      const labels: MLLabels = {
        success: (match.clientRating && match.clientRating >= 4 && !match.hadDispute) ? 1 : 0,
        rating: match.clientRating || 3,
        had_dispute: match.hadDispute ? 1 : 0,
        duration_accuracy: match.actualDuration && match.estimatedDuration
          ? match.actualDuration / match.estimatedDuration
          : 1,
        price_accuracy: match.actualPrice && match.estimatedPrice
          ? match.actualPrice / match.estimatedPrice
          : 1,
        would_repeat: match.clientWouldRepeat ? 1 : 0,
      };

      return { features, labels };
    } catch (error) {
      console.error('Failed to build training example:', error);
      return null;
    }
  }

  // ─── Log Match Event for Training ───────────────────────────
  async logMatchEvent(
    matchId: string,
    eventType: 'MATCH_CREATED' | 'MATCH_ACCEPTED' | 'MATCH_COMPLETED' | 'MATCH_CANCELLED',
    features: MLFeatureVector,
    labels?: Partial<MLLabels>
  ): Promise<void> {
    try {
      await db.mLEvent.create({
        data: {
          eventType: 'MATCH_OUTCOME',
          matchId,
          data: JSON.parse(JSON.stringify({
            eventType,
            features,
            labels: labels || null,
            timestamp: new Date().toISOString(),
          })),
        },
      });
    } catch (error) {
      console.error('Failed to log ML event:', error);
    }
  }

  // ─── Export Training Data ───────────────────────────────────
  async exportTrainingData(
    fromDate?: Date,
    toDate?: Date,
    limit: number = 10000
  ): Promise<TrainingExample[]> {
    try {
      const events = await db.mLEvent.findMany({
        where: {
          eventType: 'MATCH_OUTCOME',
          ...(fromDate || toDate ? {
            timestamp: {
              ...(fromDate ? { gte: fromDate } : {}),
              ...(toDate ? { lte: toDate } : {}),
            },
          } : {}),
        },
        orderBy: { timestamp: 'desc' },
        take: limit,
      });

      const trainingData: TrainingExample[] = [];

      for (const event of events) {
        const data = event.data as {
          features?: MLFeatureVector;
          labels?: MLLabels;
          eventType?: string;
        };

        if (data.features && data.labels && data.eventType === 'MATCH_COMPLETED') {
          trainingData.push({
            features: data.features,
            labels: data.labels,
          });
        }
      }

      return trainingData;
    } catch (error) {
      console.error('Failed to export training data:', error);
      return [];
    }
  }

  // ─── Heuristic Predict Score (Until ML Model Available) ─────
  calculateHeuristicPredictScore(features: MLFeatureVector): number {
    let score = 0.5; // Base probability

    // Worker quality factors
    score += (features.worker_trust - 0.6) * 0.3;
    score += (features.worker_category_rating - 0.6) * 0.2;

    // Experience factors
    score += Math.min(features.worker_category_orders / 3, 0.1);
    score += Math.min(features.worker_client_type_orders / 3, 0.05);

    // Match quality
    score += (features.match_score - 0.5) * 0.2;

    // Distance penalty
    score -= features.distance * 0.1;

    // Client factors
    score += (features.client_payment_rate - 0.8) * 0.1;
    score -= features.client_disputes * 0.2;

    // Context bonuses
    if (features.was_first_recommendation) {
      score += 0.05; // First choice tends to be better
    }

    // Normalize to [0.1, 0.95]
    return Math.max(0.1, Math.min(0.95, score));
  }

  // ─── Get Feature Statistics ─────────────────────────────────
  async getFeatureStatistics(): Promise<{
    totalExamples: number;
    avgSuccessRate: number;
    featureMeans: Partial<MLFeatureVector>;
    featureStdDevs: Partial<MLFeatureVector>;
  }> {
    const examples = await this.exportTrainingData(undefined, undefined, 5000);

    if (examples.length === 0) {
      return {
        totalExamples: 0,
        avgSuccessRate: 0,
        featureMeans: {},
        featureStdDevs: {},
      };
    }

    // Calculate success rate
    const avgSuccessRate = examples.reduce((sum, e) => sum + e.labels.success, 0) / examples.length;

    // Calculate feature means
    const featureKeys = Object.keys(examples[0].features) as (keyof MLFeatureVector)[];
    const featureMeans: Partial<MLFeatureVector> = {};
    const featureStdDevs: Partial<MLFeatureVector> = {};

    for (const key of featureKeys) {
      const values = examples.map(e => e.features[key]);
      const mean = values.reduce((a, b) => a + b, 0) / values.length;
      featureMeans[key] = mean;

      const variance = values.reduce((sum, v) => sum + Math.pow(v - mean, 2), 0) / values.length;
      featureStdDevs[key] = Math.sqrt(variance);
    }

    return {
      totalExamples: examples.length,
      avgSuccessRate,
      featureMeans,
      featureStdDevs,
    };
  }

  // ─── Analyze Feature Importance (Simple Correlation) ────────
  async analyzeFeatureImportance(): Promise<Array<{
    feature: string;
    correlation: number;
    importance: 'high' | 'medium' | 'low';
  }>> {
    const examples = await this.exportTrainingData(undefined, undefined, 5000);

    if (examples.length < 100) {
      return []; // Not enough data
    }

    const featureKeys = Object.keys(examples[0].features) as (keyof MLFeatureVector)[];
    const results: Array<{
      feature: string;
      correlation: number;
      importance: 'high' | 'medium' | 'low';
    }> = [];

    const successValues = examples.map(e => e.labels.success);
    const successMean = successValues.reduce((a, b) => a + b, 0) / successValues.length;

    for (const key of featureKeys) {
      const featureValues = examples.map(e => e.features[key]);
      const featureMean = featureValues.reduce((a, b) => a + b, 0) / featureValues.length;

      // Calculate Pearson correlation
      let numerator = 0;
      let denomFeature = 0;
      let denomSuccess = 0;

      for (let i = 0; i < examples.length; i++) {
        const featureDiff = featureValues[i] - featureMean;
        const successDiff = successValues[i] - successMean;
        numerator += featureDiff * successDiff;
        denomFeature += featureDiff * featureDiff;
        denomSuccess += successDiff * successDiff;
      }

      const correlation = numerator / (Math.sqrt(denomFeature) * Math.sqrt(denomSuccess) || 1);
      const absCorr = Math.abs(correlation);

      results.push({
        feature: key,
        correlation,
        importance: absCorr > 0.3 ? 'high' : absCorr > 0.15 ? 'medium' : 'low',
      });
    }

    // Sort by absolute correlation
    return results.sort((a, b) => Math.abs(b.correlation) - Math.abs(a.correlation));
  }

  // ─── Generate Model Input for External Training ─────────────
  async generateTrainingCSV(): Promise<string> {
    const examples = await this.exportTrainingData();

    if (examples.length === 0) {
      return '';
    }

    const featureKeys = Object.keys(examples[0].features) as (keyof MLFeatureVector)[];
    const labelKeys = Object.keys(examples[0].labels) as (keyof MLLabels)[];

    // Header
    const header = [...featureKeys, ...labelKeys].join(',');

    // Rows
    const rows = examples.map(example => {
      const featureValues = featureKeys.map(k => example.features[k]);
      const labelValues = labelKeys.map(k => example.labels[k]);
      return [...featureValues, ...labelValues].join(',');
    });

    return [header, ...rows].join('\n');
  }

  // ─── Batch Process Historical Matches ───────────────────────
  async processHistoricalMatches(batchSize: number = 100): Promise<{
    processed: number;
    errors: number;
  }> {
    let processed = 0;
    let errors = 0;

    try {
      const settledMatches = await db.match.findMany({
        where: {
          state: 'SETTLED',
        },
        include: {
          job: {
            include: {
              employer: true,
              category: true,
            },
          },
          worker: true,
        },
        take: batchSize,
        orderBy: { updatedAt: 'desc' },
      });

      for (const match of settledMatches) {
        try {
          // Check if already processed
          const existing = await db.mLEvent.findFirst({
            where: {
              data: {
                path: ['matchId'],
                equals: match.id,
              },
            },
          });

          if (existing) continue;

          // Build features (simplified for historical data)
          const features: MLFeatureVector = {
            task_category: this.categoryEncodings.get(match.job.category?.code || '') || 0,
            task_subcategory: 0,
            task_complexity: 0.5,
            task_urgency: URGENCY_ENCODING[match.job.urgency as UrgencyLevel] || 2,
            task_scale: SCALE_ENCODING[match.job.scale as TaskScale] || 0,
            task_price: match.agreedPrice || 0,

            client_type: CLIENT_TYPE_ENCODING[match.job.employer.clientType as ClientType] || 0,
            client_trust: (match.job.employer.trustScore || 50) / 100,
            client_orders: 0,
            client_disputes: 0,
            client_payment_rate: 0.9,

            worker_trust: (match.worker.trustScore || 50) / 100,
            worker_total_orders: 0,
            worker_category_orders: 0,
            worker_category_rating: 0.8,
            worker_client_type_orders: 0,

            match_score: (match.matchScore || 70) / 100,
            predict_score: match.predictScore || 0.7,
            distance: 0.2,
            was_first_recommendation: 1,

            hour_of_day: match.createdAt.getHours() / 24,
            day_of_week: match.createdAt.getDay() / 7,
            is_weekend: (match.createdAt.getDay() === 5 || match.createdAt.getDay() === 6) ? 1 : 0,
          };

          const labels: MLLabels = {
            success: (match.clientRating && match.clientRating >= 4) ? 1 : 0,
            rating: match.clientRating || 3,
            had_dispute: match.hadDispute ? 1 : 0,
            duration_accuracy: 1,
            price_accuracy: 1,
            would_repeat: match.clientWouldRepeat ? 1 : 0,
          };

          await this.logMatchEvent(match.id, 'MATCH_COMPLETED', features, labels);
          processed++;
        } catch (error) {
          errors++;
        }
      }
    } catch (error) {
      console.error('Failed to process historical matches:', error);
    }

    return { processed, errors };
  }
}

// ═══════════════════════════════════════════════════════════════
// SINGLETON EXPORT
// ═══════════════════════════════════════════════════════════════

export const mlPipeline = new MLPipeline();
