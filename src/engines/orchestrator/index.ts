// ═══════════════════════════════════════════════════════════════
// CONNECTOR 2036 — ORCHESTRATOR
// Координатор AI Engines: NLP → Matcher → Pricer → Risk
// ═══════════════════════════════════════════════════════════════

import type {
  NLPParseInput,
  NLPParseResult,
  MatchInput,
  MatchResult,
  PriceInput,
  PriceResult,
  RiskInput,
  RiskAssessment,
  ScaleInfo,
  ClientStats,
  GeoPoint,
} from '../types';
import type { ClientType, UrgencyLevel, Language, TrustTier } from '@prisma/client';
import { nlpEngine } from '../nlp';
import { matcherEngine } from '../matcher';
import { pricerEngine } from '../pricer';
import { riskEngine } from '../risk';
import { mlPipeline } from '../ml';
import { db } from '@/lib/db';

// ═══════════════════════════════════════════════════════════════
// TYPES
// ═══════════════════════════════════════════════════════════════

export interface TaskCreationInput {
  text: string;
  language: Language;
  photos?: string[];
  voiceInput?: boolean;
  clientId: string;
  location: GeoPoint;
  preferredDate?: Date;
}

export interface TaskCreationResult {
  success: boolean;
  taskId?: string;
  nlpResult: NLPParseResult;
  priceEstimate?: PriceResult;
  needsClarification: boolean;
  clarifications?: NLPParseResult['clarifications'];
  error?: string;
}

export interface MatchRequestInput {
  taskId: string;
  autoAssign?: boolean;
}

export interface MatchRequestResult {
  success: boolean;
  matchResult?: MatchResult;
  riskAssessment?: RiskAssessment;
  priceResult?: PriceResult;
  error?: string;
  warnings?: string[];
}

export interface FullPipelineInput {
  text: string;
  language: Language;
  photos?: string[];
  clientId: string;
  location: GeoPoint;
  preferredDate?: Date;
  autoMatch?: boolean;
}

export interface FullPipelineResult {
  taskCreation: TaskCreationResult;
  matching?: MatchRequestResult;
  finalPrice?: PriceResult;
  overallConfidence: number;
  estimatedArrival?: Date;
  warnings: string[];
}

// ═══════════════════════════════════════════════════════════════
// ORCHESTRATOR IMPLEMENTATION
// ═══════════════════════════════════════════════════════════════

export class Orchestrator {
  // ─── Step 1: Parse Task with NLP ────────────────────────────
  async parseTask(input: TaskCreationInput): Promise<TaskCreationResult> {
    try {
      // Get client context
      const client = await db.employer.findUnique({
        where: { id: input.clientId },
        include: {
          jobs: {
            select: { category: { select: { code: true } } },
            take: 10,
            orderBy: { createdAt: 'desc' },
          },
        },
      });

      if (!client) {
        return {
          success: false,
          nlpResult: {} as NLPParseResult,
          needsClarification: false,
          error: 'Client not found',
        };
      }

      // Parse with NLP
      const nlpInput: NLPParseInput = {
        text: input.text,
        language: input.language,
        photos: input.photos,
        voiceInput: input.voiceInput,
        clientContext: {
          clientType: client.clientType as ClientType,
          previousTasks: client.jobs.map(j => j.category?.code).filter(Boolean) as string[],
          location: input.location,
        },
      };

      const nlpResult = await nlpEngine.parse(nlpInput);

      // Check if clarification needed
      const needsClarification = nlpResult.completeness.score < 0.7 || nlpResult.clarifications.length > 0;

      // Get preliminary price estimate
      let priceEstimate: PriceResult | undefined;
      if (nlpResult.confidence > 0.5) {
        const priceInput: PriceInput = {
          task: {
            categoryCode: nlpResult.category.id,
            subcategoryCode: nlpResult.subcategory.id,
            urgency: nlpResult.urgency.level,
            scale: nlpResult.scale,
            location: input.location,
            preferredDate: input.preferredDate,
            complexity: nlpResult.scale.estimatedDuration
              ? Math.min(100, nlpResult.scale.estimatedDuration * 10)
              : undefined,
          },
          client: {
            clientType: client.clientType as ClientType,
            trustScore: client.trustScore || 50,
          },
        };
        priceEstimate = await pricerEngine.calculatePrice(priceInput);
      }

      // Create task in database if confidence is sufficient
      let taskId: string | undefined;
      if (!needsClarification && nlpResult.confidence >= 0.6) {
        const startAt = input.preferredDate || new Date();
        const endAt = new Date(startAt.getTime() + 4 * 60 * 60 * 1000); // +4 hours default

        const job = await db.job.create({
          data: {
            employerId: input.clientId,
            rawText: input.text,
            title: `${nlpResult.category.id}: ${input.text.substring(0, 50)}`,
            description: input.text,
            categoryId: await this.getCategoryId(nlpResult.category.id),
            subcategoryId: await this.getSubcategoryId(nlpResult.subcategory.id),
            problemType: nlpResult.problemType,
            urgency: nlpResult.urgency.level,
            scale: nlpResult.scale.scale,
            state: 'DRAFT',
            parseConfidence: nlpResult.confidence,
            photos: input.photos || [],
            locationLat: input.location.lat,
            locationLng: input.location.lng,
            address: 'TBD', // To be resolved from coordinates
            startAt,
            endAt,
            payRate: 0, // Will be set by pricer
          },
        });
        taskId = job.id;
      }

      return {
        success: true,
        taskId,
        nlpResult,
        priceEstimate,
        needsClarification,
        clarifications: needsClarification ? nlpResult.clarifications : undefined,
      };
    } catch (error) {
      console.error('Orchestrator parseTask error:', error);
      return {
        success: false,
        nlpResult: {} as NLPParseResult,
        needsClarification: false,
        error: error instanceof Error ? error.message : 'Unknown error',
      };
    }
  }

  // ─── Step 2: Find Match for Task ────────────────────────────
  async findMatch(input: MatchRequestInput): Promise<MatchRequestResult> {
    try {
      // Get task details
      const job = await db.job.findUnique({
        where: { id: input.taskId },
        include: {
          employer: true,
          category: true,
          subcategory: true,
        },
      });

      if (!job) {
        return {
          success: false,
          error: 'Task not found',
        };
      }

      // Build match input
      const jobLocation: GeoPoint = { lat: job.locationLat, lng: job.locationLng };
      const matchInput: MatchInput = {
        taskId: job.id,
        task: {
          categoryCode: job.category?.code || 'general',
          subcategoryCode: job.subcategory?.code,
          location: jobLocation,
          urgency: job.urgency as UrgencyLevel,
          scale: job.scale,
          preferredDate: job.startAt || undefined,
          specialRequirements: [],
        },
        client: {
          id: job.employerId,
          clientType: job.employer.clientType as ClientType,
          trustScore: job.employer.trustScore || 50,
          stats: await this.getClientStats(job.employerId),
          language: (job.employer.language as Language) || 'RU',
        },
        context: {
          timestamp: new Date(),
          source: 'orchestrator',
        },
      };

      // Find match
      const matchResult = await matcherEngine.findMatch(matchInput);

      if (!matchResult.success || !matchResult.recommended) {
        return {
          success: false,
          matchResult,
          error: matchResult.reason,
        };
      }

      // Get recommended worker for risk assessment
      const worker = await db.worker.findUnique({
        where: { id: matchResult.recommended },
      });

      if (!worker) {
        return {
          success: false,
          matchResult,
          error: 'Recommended worker not found',
        };
      }

      // Assess risk
      const riskInput: RiskInput = {
        task: {
          categoryCode: job.category?.code || 'general',
          urgency: job.urgency as UrgencyLevel,
          scale: job.scale,
          confidence: job.parseConfidence || 0.7,
          hasPhotos: (job.photos as string[])?.length > 0,
          complexity: riskEngine.calculateComplexity({
            categoryCode: job.category?.code || 'general',
            urgency: job.urgency as UrgencyLevel,
            scale: job.scale,
            confidence: job.parseConfidence || 0.7,
            hasPhotos: (job.photos as string[])?.length > 0,
          }),
        },
        client: {
          id: job.employerId,
          clientType: job.employer.clientType as ClientType,
          trustScore: job.employer.trustScore || 50,
          stats: await this.getClientStats(job.employerId),
          language: (job.employer.language as Language) || 'RU',
        },
        worker: {
          id: worker.id,
          trustScore: worker.trustScore || 50,
          trustTier: (worker.trustTier as TrustTier) || 'BRONZE',
          currentLoad: worker.currentLoad || 0,
          categoryExperience: await this.getWorkerCategoryExperience(
            worker.id,
            job.category?.code || ''
          ),
          recentNegativeReviews: 0, // TODO: calculate from reviews
          language: (worker.language as Language) || 'RU',
          hasInsurance: worker.hasInsurance || false,
          hasLicense: false, // TODO: add hasLicense to Worker model if needed
          location: worker.currentLat && worker.currentLng
            ? { lat: worker.currentLat, lng: worker.currentLng }
            : undefined,
        },
        taskLocation: jobLocation,
      };

      const riskAssessment = await riskEngine.assessRisk(riskInput);

      // Calculate final price with worker info
      const priceInput: PriceInput = {
        task: {
          categoryCode: job.category?.code || 'general',
          subcategoryCode: job.subcategory?.code,
          urgency: job.urgency as UrgencyLevel,
          scale: {
            quantity: 1,
            unit: 'item',
            scale: job.scale,
            estimatedDuration: null,
            isProject: job.scale === 'PROJECT',
          },
          location: jobLocation,
          cityCode: job.cityCode || undefined,
          preferredDate: job.startAt || undefined,
        },
        client: {
          clientType: job.employer.clientType as ClientType,
          trustScore: job.employer.trustScore || 50,
        },
      };

      const priceResult = await pricerEngine.calculatePrice(priceInput);

      // Create match in database if auto-assign
      if (input.autoAssign && riskAssessment.proceedRecommendation) {
        await db.match.create({
          data: {
            jobId: job.id,
            workerId: matchResult.recommended,
            employerId: job.employerId,
            state: 'CANDIDATE',
            matchScore: matchResult.matchScore,
            predictScore: matchResult.predictScore,
            matchFactors: JSON.parse(JSON.stringify(matchResult.alternatives?.[0] || {})),
            estimatedPrice: priceResult.totalPrice,
          },
        });

        // Update job state to RESERVING (matching in progress)
        await db.job.update({
          where: { id: job.id },
          data: { state: 'RESERVING' },
        });
      }

      return {
        success: true,
        matchResult,
        riskAssessment,
        priceResult,
        warnings: [
          ...(matchResult.warnings || []),
          ...riskAssessment.warnings,
        ],
      };
    } catch (error) {
      console.error('Orchestrator findMatch error:', error);
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Unknown error',
      };
    }
  }

  // ─── Full Pipeline: Parse → Match → Price → Risk ────────────
  async runFullPipeline(input: FullPipelineInput): Promise<FullPipelineResult> {
    const warnings: string[] = [];

    // Step 1: Parse task
    const taskCreation = await this.parseTask({
      text: input.text,
      language: input.language,
      photos: input.photos,
      clientId: input.clientId,
      location: input.location,
      preferredDate: input.preferredDate,
    });

    if (!taskCreation.success || !taskCreation.taskId) {
      return {
        taskCreation,
        overallConfidence: taskCreation.nlpResult?.confidence || 0,
        warnings: taskCreation.error ? [taskCreation.error] : [],
      };
    }

    // Step 2: Find match (if requested)
    let matching: MatchRequestResult | undefined;
    if (input.autoMatch) {
      matching = await this.findMatch({
        taskId: taskCreation.taskId,
        autoAssign: true,
      });

      if (matching.warnings) {
        warnings.push(...matching.warnings);
      }
    }

    // Calculate overall confidence
    const nlpConfidence = taskCreation.nlpResult.confidence;
    const matchConfidence = matching?.matchResult?.predictScore || 0;
    const priceConfidence = taskCreation.priceEstimate?.confidence || 0;
    const overallConfidence = input.autoMatch
      ? (nlpConfidence * 0.3 + matchConfidence * 0.4 + priceConfidence * 0.3)
      : nlpConfidence;

    // Estimate arrival time
    let estimatedArrival: Date | undefined;
    if (matching?.success && taskCreation.nlpResult.urgency.level === 'CRITICAL') {
      estimatedArrival = new Date(Date.now() + 60 * 60 * 1000); // 1 hour for critical
    } else if (matching?.success) {
      estimatedArrival = new Date(Date.now() + 4 * 60 * 60 * 1000); // 4 hours default
    }

    return {
      taskCreation,
      matching,
      finalPrice: matching?.priceResult || taskCreation.priceEstimate,
      overallConfidence,
      estimatedArrival,
      warnings,
    };
  }

  // ─── Learn from Feedback ────────────────────────────────────
  async learnFromFeedback(
    matchId: string,
    feedback: {
      rating: number;
      hadDispute: boolean;
      wouldRepeat: boolean;
      actualPrice?: number;
      actualDuration?: number;
      categoryCorrection?: string;
    }
  ): Promise<void> {
    try {
      const match = await db.match.findUnique({
        where: { id: matchId },
        include: {
          job: {
            include: { category: true },
          },
        },
      });

      if (!match) return;

      // Update match with feedback
      await db.match.update({
        where: { id: matchId },
        data: {
          clientRating: feedback.rating,
          hadDispute: feedback.hadDispute,
          clientWouldRepeat: feedback.wouldRepeat,
          actualPrice: feedback.actualPrice,
          actualDuration: feedback.actualDuration,
        },
      });

      // Learn category correction if provided
      if (feedback.categoryCorrection && match.job.category) {
        await nlpEngine.learnFromCorrection(
          match.jobId,
          match.job.category.code,
          feedback.categoryCorrection
        );
      }

      // Update learned price if actual differs significantly
      if (feedback.actualPrice && match.estimatedPrice) {
        const priceDiff = Math.abs(feedback.actualPrice - match.estimatedPrice) / match.estimatedPrice;
        if (priceDiff > 0.15) {
          await pricerEngine.updateLearnedPrice(
            match.job.category?.code || 'general',
            feedback.actualPrice
          );
        }
      }

      // Log for ML training
      await mlPipeline.logMatchEvent(
        matchId,
        'MATCH_COMPLETED',
        {} as any, // Features should be extracted from match data
        {
          success: feedback.rating >= 4 && !feedback.hadDispute ? 1 : 0,
          rating: feedback.rating,
          had_dispute: feedback.hadDispute ? 1 : 0,
          would_repeat: feedback.wouldRepeat ? 1 : 0,
        }
      );
    } catch (error) {
      console.error('Failed to learn from feedback:', error);
    }
  }

  // ─── Helper Methods ─────────────────────────────────────────

  private async getCategoryId(code: string): Promise<string | undefined> {
    const category = await db.category.findUnique({
      where: { code },
      select: { id: true },
    });
    return category?.id;
  }

  private async getSubcategoryId(code: string): Promise<string | undefined> {
    if (!code) return undefined;
    const subcategory = await db.subcategory.findUnique({
      where: { code },
      select: { id: true },
    });
    return subcategory?.id;
  }

  private async getClientStats(clientId: string): Promise<ClientStats> {
    const employer = await db.employer.findUnique({
      where: { id: clientId },
      include: {
        jobs: {
          select: {
            state: true,
            totalPrice: true,
          },
        },
      },
    });

    if (!employer) {
      return this.getDefaultClientStats();
    }

    const jobs = employer.jobs;
    const completed = jobs.filter((j: { state: string }) => j.state === 'PAID_OUT' || j.state === 'CLOSED').length;
    const cancelled = jobs.filter((j: { state: string }) => j.state === 'CLOSED').length;
    const totalSpent = jobs.reduce((sum: number, j: { totalPrice: number | null }) => sum + (j.totalPrice || 0), 0);

    return {
      ordersTotal: jobs.length,
      ordersCompleted: completed,
      ordersCancelled: cancelled,
      disputesTotal: 0,
      disputesInitiated: 0,
      avgOrderValue: jobs.length > 0 ? totalSpent / jobs.length : 0,
      totalSpent,
      avgRatingGiven: 4.0,
      paymentOnTimeRate: 0.9,
      avgPaymentDelay: 0,
      repeatWorkerRate: 0.3,
    };
  }

  private getDefaultClientStats(): ClientStats {
    return {
      ordersTotal: 0,
      ordersCompleted: 0,
      ordersCancelled: 0,
      disputesTotal: 0,
      disputesInitiated: 0,
      avgOrderValue: 0,
      totalSpent: 0,
      avgRatingGiven: 4.0,
      paymentOnTimeRate: 0.9,
      avgPaymentDelay: 0,
      repeatWorkerRate: 0,
    };
  }

  private async getWorkerCategoryExperience(
    workerId: string,
    categoryCode: string
  ): Promise<number> {
    const count = await db.match.count({
      where: {
        workerId,
        state: 'SETTLED',
        job: {
          category: { code: categoryCode },
        },
      },
    });
    return count;
  }
}

// ═══════════════════════════════════════════════════════════════
// SINGLETON EXPORT
// ═══════════════════════════════════════════════════════════════

export const orchestrator = new Orchestrator();
