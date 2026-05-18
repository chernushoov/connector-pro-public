// ═══════════════════════════════════════════════════════════════
// CONNECTOR 2036 — AI ENGINES
// Central export for all AI/ML engines
// ═══════════════════════════════════════════════════════════════

// Types
export * from './types';

// Engines
export { nlpEngine, NLPEngine } from './nlp';
export { matcherEngine, MatcherEngine } from './matcher';
export { pricerEngine, PricerEngine } from './pricer';
export { riskEngine, RiskEngine } from './risk';
export { mlPipeline, MLPipeline } from './ml';

// Orchestrator
export {
  orchestrator,
  Orchestrator,
  type TaskCreationInput,
  type TaskCreationResult,
  type MatchRequestInput,
  type MatchRequestResult,
  type FullPipelineInput,
  type FullPipelineResult,
} from './orchestrator';

// ═══════════════════════════════════════════════════════════════
// CONVENIENCE FUNCTIONS
// ═══════════════════════════════════════════════════════════════

import { orchestrator } from './orchestrator';
import type { Language } from '@prisma/client';
import type { GeoPoint } from './types';

/**
 * Quick task creation from natural language
 */
export async function createTaskFromText(
  text: string,
  clientId: string,
  location: GeoPoint,
  language: Language = 'RU'
) {
  return orchestrator.parseTask({
    text,
    language,
    clientId,
    location,
  });
}

/**
 * Full pipeline: parse → match → price → assess risk
 */
export async function processTaskRequest(
  text: string,
  clientId: string,
  location: GeoPoint,
  options?: {
    language?: Language;
    photos?: string[];
    preferredDate?: Date;
    autoMatch?: boolean;
  }
) {
  return orchestrator.runFullPipeline({
    text,
    clientId,
    location,
    language: options?.language || 'RU',
    photos: options?.photos,
    preferredDate: options?.preferredDate,
    autoMatch: options?.autoMatch ?? false,
  });
}

/**
 * Find best worker match for existing task
 */
export async function findWorkerMatch(taskId: string, autoAssign = false) {
  return orchestrator.findMatch({
    taskId,
    autoAssign,
  });
}

/**
 * Submit feedback after job completion
 */
export async function submitFeedback(
  matchId: string,
  feedback: {
    rating: number;
    hadDispute?: boolean;
    wouldRepeat?: boolean;
    actualPrice?: number;
    categoryCorrection?: string;
  }
) {
  return orchestrator.learnFromFeedback(matchId, {
    rating: feedback.rating,
    hadDispute: feedback.hadDispute ?? false,
    wouldRepeat: feedback.wouldRepeat ?? false,
    actualPrice: feedback.actualPrice,
    categoryCorrection: feedback.categoryCorrection,
  });
}
