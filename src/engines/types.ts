// ═══════════════════════════════════════════════════════════════
// CONNECTOR 2036 — AI ENGINES TYPE DEFINITIONS
// Типы для NLP, Matcher, Pricer, Risk engines
// ═══════════════════════════════════════════════════════════════

import type {
  ClientType,
  UrgencyLevel,
  ProblemType,
  TaskScale,
  Language,
  TrustTier
} from '@prisma/client';

// ═══════════════════════════════════════════════════════════════
// COMMON TYPES
// ═══════════════════════════════════════════════════════════════

export interface GeoPoint {
  lat: number;
  lng: number;
}

export interface TimeSlotInfo {
  from: string;  // "08:00"
  to: string;    // "18:00"
}

export interface DaySchedule {
  available: boolean;
  from?: string;
  to?: string;
}

export interface WeekSchedule {
  sunday: DaySchedule;
  monday: DaySchedule;
  tuesday: DaySchedule;
  wednesday: DaySchedule;
  thursday: DaySchedule;
  friday: DaySchedule;
  saturday: DaySchedule;
}

// ═══════════════════════════════════════════════════════════════
// NLP ENGINE TYPES
// ═══════════════════════════════════════════════════════════════

export interface NLPParseInput {
  text: string;
  language: Language;
  photos?: string[];
  voiceInput?: boolean;
  clientContext?: {
    clientType?: ClientType;
    previousTasks?: string[];  // category codes
    location?: GeoPoint;
  };
}

export interface Classification {
  id: string;
  confidence: number;
  alternatives?: Array<{
    id: string;
    confidence: number;
  }>;
}

export interface UrgencyAssessment {
  level: UrgencyLevel;
  score: number;  // 0-1
  factors: string[];
}

export interface ScaleInfo {
  quantity: number;
  unit: string;
  scale: TaskScale;
  estimatedDuration: number | null;  // hours
  isProject: boolean;
}

export interface ExtractedEntities {
  locations: Array<{
    text: string;
    cityCode?: string;
    districtCode?: string;
  }>;
  times: Array<{
    text: string;
    type: 'date' | 'time' | 'relative' | 'duration';
    value?: Date | string;
  }>;
  quantities: Array<{
    value: number;
    unit: string;
    text: string;
  }>;
  serviceKeywords: string[];
  problemKeywords: string[];
  urgencyMarkers: Array<{
    type: 'critical' | 'high' | 'medium' | 'low';
    text: string;
  }>;
  budgetMarkers: Array<{
    min?: number;
    max?: number;
    text: string;
  }>;
  clientTypeMarkers: string[];
}

export interface ClarificationQuestion {
  field: string;
  question: string;
  questionRu: string;
  questionHe: string;
  options?: Array<{
    value: string;
    labelRu: string;
    labelHe: string;
  }>;
}

export interface CompletenessInfo {
  score: number;  // 0-1
  missing: string[];
  optional: string[];
}

export interface NLPParseResult {
  category: Classification;
  subcategory: Classification;
  problemType: ProblemType;
  urgency: UrgencyAssessment;
  scale: ScaleInfo;
  clientTypeHint?: ClientType;
  entities: ExtractedEntities;
  completeness: CompletenessInfo;
  clarifications: ClarificationQuestion[];
  confidence: number;  // overall 0-1
}

// ═══════════════════════════════════════════════════════════════
// MATCHER ENGINE TYPES
// ═══════════════════════════════════════════════════════════════

export interface MatchRequirements {
  categories: string[];           // category codes
  subcategories?: string[];       // subcategory codes
  location: GeoPoint;
  maxDistance: number;            // km
  minTrustScore: number;          // 0-100
  minTotalOrders: number;
  minCategoryExperience: number;
  availability?: {
    date?: Date;
    slot?: TimeSlotInfo;
    asap?: boolean;
  };
  requiredDocuments: string[];    // 'license', 'insurance'
  requiredCapabilities: string[]; // 'works_with_enterprise', 'can_issue_invoice'
  languagePreference?: Language;
  minInsuranceAmount?: number;
}

export interface MatchFactor {
  name: string;
  value: number;      // normalized 0-1
  weight: number;     // factor weight
  contribution: number; // value * weight
  rawValue?: number;  // original value (e.g., distance in km)
  description?: string;
}

export interface MatchCandidate {
  workerId: string;
  matchScore: number;     // 0-100
  predictScore: number;   // 0-1 (probability of success)
  factors: MatchFactor[];
  warnings: string[];
  rank: number;
}

export interface MatchWeights {
  trustScore: number;
  categoryExperience: number;
  categorySuccess: number;
  clientTypeExperience: number;
  clientTypeSuccess: number;
  distance: number;
  availability: number;
  previousInteraction: number;
  currentLoad: number;
  responseRate: number;
}

export interface InteractionHistory {
  exists: boolean;
  count?: number;
  avgRating?: number;
  lastInteraction?: Date;
}

export interface MatchInput {
  taskId: string;
  task: {
    categoryCode: string;
    subcategoryCode?: string;
    location: GeoPoint;
    urgency: UrgencyLevel;
    scale: TaskScale;
    preferredDate?: Date;
    preferredTimeSlot?: TimeSlotInfo;
    specialRequirements?: string[];
  };
  client: {
    id: string;
    clientType: ClientType;
    trustScore: number;
    stats: ClientStats;
    requirements?: {
      requiresLicense?: boolean;
      requiresInsurance?: boolean;
      minInsuranceAmount?: number;
      requiresInvoice?: boolean;
    };
    language?: Language;
  };
  context?: {
    timestamp?: Date;
    source?: string;
  };
}

export interface MatchResult {
  success: boolean;
  reason?: 'no_candidates' | 'all_filtered' | 'error';
  recommended?: string;         // workerId
  matchScore?: number;
  predictScore?: number;
  explanation?: string;
  warnings?: string[];
  alternatives?: Array<{
    workerId: string;
    matchScore: number;
    predictScore: number;
  }>;
  relaxedRequirements?: Partial<MatchRequirements>;
}

// ═══════════════════════════════════════════════════════════════
// PRICER ENGINE TYPES
// ═══════════════════════════════════════════════════════════════

export interface PriceModifier {
  type: 'urgency' | 'scale' | 'location' | 'time' | 'demand' | 'client_type' | 'complexity';
  factor: number;
  reason: string;
  description?: string;
}

export interface PriceBounds {
  min: number;
  max: number;
}

export interface PriceInput {
  task: {
    categoryCode: string;
    subcategoryCode?: string;
    urgency: UrgencyLevel;
    scale: ScaleInfo;
    location: GeoPoint;
    cityCode?: string;
    preferredDate?: Date;
    preferredTimeSlot?: TimeSlotInfo;
    complexity?: number;  // 0-100
  };
  client: {
    clientType: ClientType;
    trustScore: number;
  };
  context?: {
    timestamp?: Date;
    demandLevel?: number;  // 0-1
    supplyLevel?: number;  // 0-1
  };
}

export interface PriceBreakdown {
  lines: Array<{
    label: string;
    amount: number;
    isModifier?: boolean;
  }>;
}

export interface PriceResult {
  basePrice: number;
  modifiers: PriceModifier[];
  finalPrice: number;
  serviceFee: number;
  totalPrice: number;
  currency: 'ILS';
  breakdown: PriceBreakdown;
  confidence?: number;  // 0-1, how confident is the price estimate
}

// ═══════════════════════════════════════════════════════════════
// RISK ENGINE TYPES
// ═══════════════════════════════════════════════════════════════

export type RiskSource = 'client' | 'worker' | 'task' | 'compatibility';

export type RiskType =
  | 'payment_delay'
  | 'dispute_prone'
  | 'new_client'
  | 'low_trust'
  | 'worker_overload'
  | 'low_experience'
  | 'recent_issues'
  | 'vague_request'
  | 'high_complexity'
  | 'no_photos'
  | 'language_mismatch'
  | 'distance_warning'
  | 'timing_conflict';

export interface Risk {
  type: RiskType;
  score: number;      // 0-1, severity
  source: RiskSource;
  description: string;
  data?: Record<string, unknown>;
}

export interface Mitigation {
  riskType: RiskType;
  action: string;
  description: string;
  params?: Record<string, unknown>;
  automated: boolean;
}

export interface RiskInput {
  task: {
    categoryCode: string;
    urgency: UrgencyLevel;
    scale: TaskScale;
    confidence: number;
    hasPhotos: boolean;
    complexity?: number;
  };
  client: {
    id: string;
    clientType: ClientType;
    trustScore: number;
    stats: ClientStats;
    language?: Language;
  };
  worker: {
    id: string;
    trustScore: number;
    trustTier: TrustTier;
    currentLoad: number;
    categoryExperience: number;
    recentNegativeReviews?: number;
    language?: Language;
    hasInsurance?: boolean;
    hasLicense?: boolean;
    location?: GeoPoint;
  };
  taskLocation?: GeoPoint;
}

export interface RiskAssessment {
  overallScore: number;  // 0-1
  level: 'low' | 'medium' | 'high' | 'critical';
  risks: Risk[];
  mitigations: Mitigation[];
  warnings: string[];
  proceedRecommendation: boolean;
}

// ═══════════════════════════════════════════════════════════════
// STATS TYPES (for ML training)
// ═══════════════════════════════════════════════════════════════

export interface StatsBlock {
  ordersTotal: number;
  ordersCompleted: number;
  ordersCancelled: number;
  disputesTotal: number;
  disputesLost: number;
  avgRating: number;
  avgResponseTime: number;  // seconds
  avgCompletionTime: number;  // vs estimated
  onTimeRate: number;  // 0-1
  repeatClientRate: number;  // 0-1
}

export interface WorkerStats {
  total: StatsBlock;
  byCategory: Record<string, StatsBlock>;
  byClientType: Record<ClientType, StatsBlock>;
  last30Days: StatsBlock;
  last90Days: StatsBlock;
}

export interface ClientStats {
  ordersTotal: number;
  ordersCompleted: number;
  ordersCancelled: number;
  disputesTotal: number;
  disputesInitiated: number;
  avgOrderValue: number;
  totalSpent: number;
  avgRatingGiven: number;
  paymentOnTimeRate: number;  // 0-1
  avgPaymentDelay: number;  // days
  repeatWorkerRate: number;  // 0-1
}

// ═══════════════════════════════════════════════════════════════
// ML EVENT TYPES (for training pipeline)
// ═══════════════════════════════════════════════════════════════

export interface MLFeatureVector {
  // Task features
  task_category: number;
  task_subcategory: number;
  task_complexity: number;
  task_urgency: number;
  task_scale: number;
  task_price: number;

  // Client features
  client_type: number;
  client_trust: number;
  client_orders: number;
  client_disputes: number;
  client_payment_rate: number;

  // Worker features
  worker_trust: number;
  worker_total_orders: number;
  worker_category_orders: number;
  worker_category_rating: number;
  worker_client_type_orders: number;

  // Match features
  match_score: number;
  predict_score: number;
  distance: number;
  was_first_recommendation: number;

  // Context features
  hour_of_day: number;
  day_of_week: number;
  is_weekend: number;
}

export interface MLLabels {
  success: number;       // 1 if rating >= 4 and no dispute
  rating: number;        // 1-5
  had_dispute: number;   // 0 or 1
  duration_accuracy: number;  // actual/estimated
  price_accuracy: number;     // actual/estimated
  would_repeat: number;       // 0 or 1
}

export interface TrainingExample {
  features: MLFeatureVector;
  labels: MLLabels;
}

// ═══════════════════════════════════════════════════════════════
// ENGINE INTERFACES
// ═══════════════════════════════════════════════════════════════

export interface INLPEngine {
  parse(input: NLPParseInput): Promise<NLPParseResult>;
  learnFromCorrection(
    taskId: string,
    predictedCategory: string,
    actualCategory: string
  ): Promise<void>;
}

export interface IMatcherEngine {
  findMatch(input: MatchInput): Promise<MatchResult>;
  getWeights(clientType: ClientType): MatchWeights;
  updateWeights(newWeights: Partial<MatchWeights>): Promise<void>;
}

export interface IPricerEngine {
  calculatePrice(input: PriceInput): Promise<PriceResult>;
  getBasePrice(categoryCode: string, subcategoryCode?: string): Promise<number>;
  updateLearnedPrice(categoryCode: string, price: number): Promise<void>;
}

export interface IRiskEngine {
  assessRisk(input: RiskInput): Promise<RiskAssessment>;
  calculateComplexity(task: RiskInput['task']): number;
}

// ═══════════════════════════════════════════════════════════════
// CONSTANTS
// ═══════════════════════════════════════════════════════════════

export const DEFAULT_MATCH_WEIGHTS: MatchWeights = {
  trustScore: 0.15,
  categoryExperience: 0.15,
  categorySuccess: 0.15,
  clientTypeExperience: 0.10,
  clientTypeSuccess: 0.10,
  distance: 0.10,
  availability: 0.10,
  previousInteraction: 0.05,
  currentLoad: 0.05,
  responseRate: 0.05,
};

export const CLIENT_TYPE_WEIGHT_ADJUSTMENTS: Record<ClientType, Partial<MatchWeights>> = {
  PRIVATE: {
    distance: 0.15,
    trustScore: 0.20,
  },
  LANDLORD: {},
  CONTRACTOR: {
    clientTypeExperience: 0.15,
    clientTypeSuccess: 0.15,
    distance: 0.05,
  },
  BUSINESS: {
    trustScore: 0.20,
    responseRate: 0.10,
  },
  MANAGEMENT: {
    clientTypeExperience: 0.15,
    previousInteraction: 0.10,
  },
  ENTERPRISE: {
    clientTypeExperience: 0.15,
    categoryExperience: 0.20,
    distance: 0.03,
  },
};

export const URGENCY_PRICE_MODIFIERS: Record<UrgencyLevel, number> = {
  CRITICAL: 1.30,
  HIGH: 1.15,
  MEDIUM: 1.00,
  LOW: 1.00,
  SCHEDULED: 0.95,
};

export const TIME_WINDOWS = {
  RESERVE_WINDOW_MS: 90 * 60 * 1000,        // 90 minutes
  LOCK_WINDOW_MS: 30 * 60 * 1000,           // 30 minutes
  VERIFICATION_WINDOW_MS: 24 * 60 * 60 * 1000,  // 24 hours
  ARCHIVE_DELAY_MS: 30 * 24 * 60 * 60 * 1000,   // 30 days
  PRESENCE_PING_INTERVAL_MS: 5 * 60 * 1000,     // 5 minutes
};
