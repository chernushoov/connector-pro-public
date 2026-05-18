// ═══════════════════════════════════════════════════════════════
// CONNECTOR 2036 — NLP ENGINE
// Парсинг текстовых запросов → структурированные данные для matching
// ═══════════════════════════════════════════════════════════════

import type {
  INLPEngine,
  NLPParseInput,
  NLPParseResult,
  Classification,
  UrgencyAssessment,
  ScaleInfo,
  ExtractedEntities,
  CompletenessInfo,
  ClarificationQuestion,
} from '../types';
import type { ProblemType, UrgencyLevel, TaskScale, Language, ClientType } from '@prisma/client';
import { db } from '@/lib/db';

// ═══════════════════════════════════════════════════════════════
// KEYWORD DICTIONARIES (Multi-language)
// ═══════════════════════════════════════════════════════════════

// Urgency keywords по языкам
const URGENCY_KEYWORDS: Record<UrgencyLevel, Record<Language, string[]>> = {
  CRITICAL: {
    RU: ['срочно', 'сейчас', 'немедленно', 'экстренно', 'авария', 'затопило', 'горит', 'заблокирован'],
    HE: ['דחוף', 'עכשיו', 'מיד', 'חירום', 'הצפה', 'שריפה', 'נעול'],
    EN: ['urgent', 'emergency', 'now', 'immediately', 'asap', 'flooding', 'fire', 'locked out'],
    AR: ['طوارئ', 'فوري', 'الآن', 'عاجل'],
  },
  HIGH: {
    RU: ['сегодня', 'побыстрее', 'как можно скорее', 'очень нужно'],
    HE: ['היום', 'מהר', 'בהקדם'],
    EN: ['today', 'quickly', 'soon'],
    AR: ['اليوم', 'بسرعة'],
  },
  MEDIUM: {
    RU: ['на неделе', 'в ближайшие дни', 'когда удобно'],
    HE: ['השבוע', 'בימים הקרובים'],
    EN: ['this week', 'few days', 'soon'],
    AR: ['هذا الأسبوع'],
  },
  LOW: {
    RU: ['не срочно', 'когда-нибудь', 'потом'],
    HE: ['לא דחוף', 'מתי שנוח'],
    EN: ['not urgent', 'whenever', 'no rush'],
    AR: ['غير عاجل'],
  },
  SCHEDULED: {
    RU: ['на дату', 'запланировать', 'назначить'],
    HE: ['לתאריך', 'לקבוע'],
    EN: ['schedule', 'book for', 'appointment'],
    AR: ['موعد'],
  },
};

// Problem type keywords
const PROBLEM_TYPE_KEYWORDS: Record<ProblemType, Record<Language, string[]>> = {
  REPAIR: {
    RU: ['ремонт', 'починить', 'исправить', 'не работает', 'сломался', 'течёт', 'протекает'],
    HE: ['תיקון', 'לתקן', 'לא עובד', 'שבור', 'נזילה'],
    EN: ['repair', 'fix', 'broken', 'not working', 'leak', 'damaged'],
    AR: ['إصلاح', 'تصليح'],
  },
  INSTALLATION: {
    RU: ['установить', 'установка', 'монтаж', 'поставить', 'подключить'],
    HE: ['התקנה', 'להתקין', 'לחבר'],
    EN: ['install', 'installation', 'mount', 'connect', 'setup'],
    AR: ['تركيب'],
  },
  REPLACEMENT: {
    RU: ['заменить', 'замена', 'поменять', 'новый вместо'],
    HE: ['החלפה', 'להחליף'],
    EN: ['replace', 'replacement', 'change', 'swap'],
    AR: ['استبدال'],
  },
  MAINTENANCE: {
    RU: ['обслуживание', 'чистка', 'почистить', 'профилактика'],
    HE: ['תחזוקה', 'ניקוי', 'לנקות'],
    EN: ['maintenance', 'clean', 'cleaning', 'service'],
    AR: ['صيانة'],
  },
  DIAGNOSIS: {
    RU: ['проверить', 'диагностика', 'посмотреть', 'что случилось'],
    HE: ['בדיקה', 'לבדוק', 'אבחון'],
    EN: ['check', 'diagnose', 'inspect', 'assessment'],
    AR: ['فحص'],
  },
  CONSULTATION: {
    RU: ['консультация', 'совет', 'спросить', 'узнать'],
    HE: ['ייעוץ', 'לייעץ'],
    EN: ['consultation', 'advice', 'consult'],
    AR: ['استشارة'],
  },
};

// Quantity patterns (regex)
const QUANTITY_PATTERNS = [
  // Russian
  { regex: /(\d+)\s*(штук|шт|единиц|комнат|комнаты|окон|дверей|кранов|розеток|точек)/gi, lang: 'RU' },
  { regex: /(\d+)\s*(кв\.?\s*м|квадратов|квадратных метров|м2|m2)/gi, lang: 'RU', unit: 'sqm' },
  // Hebrew
  { regex: /(\d+)\s*(יחידות|חדרים|חלונות|דלתות|ברזים|שקעים)/gi, lang: 'HE' },
  { regex: /(\d+)\s*(מ"ר|מטר מרובע)/gi, lang: 'HE', unit: 'sqm' },
  // English
  { regex: /(\d+)\s*(units?|rooms?|windows?|doors?|faucets?|outlets?)/gi, lang: 'EN' },
  { regex: /(\d+)\s*(sq\.?\s*m|square meters?|sqm|m2)/gi, lang: 'EN', unit: 'sqm' },
];

// Time patterns
const TIME_PATTERNS = [
  // Russian
  { regex: /сегодня/gi, type: 'relative' as const, value: 'today' },
  { regex: /завтра/gi, type: 'relative' as const, value: 'tomorrow' },
  { regex: /послезавтра/gi, type: 'relative' as const, value: 'day_after' },
  { regex: /на этой неделе/gi, type: 'relative' as const, value: 'this_week' },
  { regex: /(\d{1,2})[.\/](\d{1,2})/g, type: 'date' as const },
  // Hebrew
  { regex: /היום/gi, type: 'relative' as const, value: 'today' },
  { regex: /מחר/gi, type: 'relative' as const, value: 'tomorrow' },
  // English
  { regex: /today/gi, type: 'relative' as const, value: 'today' },
  { regex: /tomorrow/gi, type: 'relative' as const, value: 'tomorrow' },
];

// ═══════════════════════════════════════════════════════════════
// NLP ENGINE IMPLEMENTATION
// ═══════════════════════════════════════════════════════════════

export class NLPEngine implements INLPEngine {
  private categoryKeywords: Map<string, string[]> = new Map();
  private subcategoryKeywords: Map<string, string[]> = new Map();
  private initialized = false;

  // ─── Initialize with keywords from DB ─────────────────────────
  async initialize(): Promise<void> {
    if (this.initialized) return;

    try {
      // Load categories with keywords
      const categories = await db.category.findMany({
        where: { isActive: true },
        include: { subcategories: true },
      });

      for (const cat of categories) {
        const keywords = cat.keywords as string[] || [];
        this.categoryKeywords.set(cat.code, keywords);

        for (const sub of cat.subcategories) {
          const subKeywords = sub.keywords as string[] || [];
          this.subcategoryKeywords.set(sub.code, subKeywords);
        }
      }

      this.initialized = true;
      console.log(`NLP Engine initialized with ${categories.length} categories`);
    } catch (error) {
      console.error('Failed to initialize NLP Engine:', error);
      // Continue with empty keywords - will use fallback matching
    }
  }

  // ─── Main Parse Function ──────────────────────────────────────
  async parse(input: NLPParseInput): Promise<NLPParseResult> {
    await this.initialize();

    const { text, language } = input;
    const normalizedText = this.preprocess(text, language);

    // Step 1: Extract entities
    const entities = this.extractEntities(normalizedText, language);

    // Step 2: Classify category
    const category = await this.classifyCategory(normalizedText, entities);

    // Step 3: Classify subcategory
    const subcategory = await this.classifySubcategory(normalizedText, entities, category.id);

    // Step 4: Detect problem type
    const problemType = this.detectProblemType(normalizedText, language);

    // Step 5: Assess urgency
    const urgency = this.assessUrgency(normalizedText, language, problemType);

    // Step 6: Extract scale
    const scale = this.extractScale(normalizedText, entities);

    // Step 7: Detect client type hints
    const clientTypeHint = this.detectClientTypeHint(normalizedText, language);

    // Step 8: Check completeness
    const completeness = this.checkCompleteness({
      category,
      subcategory,
      problemType,
      urgency,
      scale,
      entities,
    });

    // Step 9: Generate clarification questions if needed
    const clarifications = completeness.score < 0.7
      ? this.generateClarifications(completeness.missing, language)
      : [];

    // Step 10: Calculate overall confidence
    const confidence = this.calculateOverallConfidence({
      category,
      subcategory,
      urgency,
    });

    return {
      category,
      subcategory,
      problemType,
      urgency,
      scale,
      clientTypeHint,
      entities,
      completeness,
      clarifications,
      confidence,
    };
  }

  // ─── Preprocessing ────────────────────────────────────────────
  private preprocess(text: string, language: Language): string {
    return text
      .toLowerCase()
      .trim()
      .normalize('NFKC')
      .replace(/\s+/g, ' ');
  }

  // ─── Entity Extraction ────────────────────────────────────────
  private extractEntities(text: string, language: Language): ExtractedEntities {
    const entities: ExtractedEntities = {
      locations: [],
      times: [],
      quantities: [],
      serviceKeywords: [],
      problemKeywords: [],
      urgencyMarkers: [],
      budgetMarkers: [],
      clientTypeMarkers: [],
    };

    // Extract quantities
    for (const pattern of QUANTITY_PATTERNS) {
      const matches = [...text.matchAll(pattern.regex)];
      for (const match of matches) {
        entities.quantities.push({
          value: parseInt(match[1], 10),
          unit: pattern.unit || match[2] || 'unit',
          text: match[0],
        });
      }
    }

    // Extract times
    for (const pattern of TIME_PATTERNS) {
      const matches = [...text.matchAll(pattern.regex)];
      for (const match of matches) {
        entities.times.push({
          text: match[0],
          type: pattern.type,
          value: pattern.value,
        });
      }
    }

    // Extract urgency markers
    for (const [level, langKeywords] of Object.entries(URGENCY_KEYWORDS)) {
      const keywords = langKeywords[language] || [];
      for (const keyword of keywords) {
        if (text.includes(keyword)) {
          entities.urgencyMarkers.push({
            type: level.toLowerCase() as 'critical' | 'high' | 'medium' | 'low',
            text: keyword,
          });
        }
      }
    }

    // Extract problem keywords
    for (const [type, langKeywords] of Object.entries(PROBLEM_TYPE_KEYWORDS)) {
      const keywords = langKeywords[language] || [];
      for (const keyword of keywords) {
        if (text.includes(keyword)) {
          entities.problemKeywords.push(keyword);
        }
      }
    }

    // Extract service keywords (from loaded category keywords)
    for (const [code, keywords] of this.categoryKeywords) {
      for (const keyword of keywords) {
        if (text.includes(keyword.toLowerCase())) {
          entities.serviceKeywords.push(keyword);
        }
      }
    }

    // Extract budget markers (e.g., "до 500 шекелей")
    const budgetPatterns = [
      /до\s*(\d+)\s*(шекел|₪|ils)/gi,
      /(\d+)\s*-\s*(\d+)\s*(шекел|₪|ils)/gi,
      /עד\s*(\d+)\s*(שקל|₪)/gi,
      /budget\s*[:;]?\s*(\d+)/gi,
    ];
    for (const pattern of budgetPatterns) {
      const matches = [...text.matchAll(pattern)];
      for (const match of matches) {
        entities.budgetMarkers.push({
          max: parseInt(match[1] || match[2], 10),
          min: match[1] && match[2] ? parseInt(match[1], 10) : undefined,
          text: match[0],
        });
      }
    }

    return entities;
  }

  // ─── Category Classification ──────────────────────────────────
  private async classifyCategory(
    text: string,
    entities: ExtractedEntities
  ): Promise<Classification> {
    const scores: Map<string, number> = new Map();

    // Score by keyword matching
    for (const [code, keywords] of this.categoryKeywords) {
      let score = 0;
      for (const keyword of keywords) {
        if (text.includes(keyword.toLowerCase())) {
          score += 1;
        }
      }
      // Normalize by number of keywords
      const normalizedScore = keywords.length > 0 ? score / keywords.length : 0;
      scores.set(code, normalizedScore);
    }

    // Boost from service keywords found
    for (const kw of entities.serviceKeywords) {
      for (const [code, keywords] of this.categoryKeywords) {
        if (keywords.includes(kw)) {
          scores.set(code, (scores.get(code) || 0) + 0.2);
        }
      }
    }

    // Sort and get top results
    const sorted = [...scores.entries()].sort((a, b) => b[1] - a[1]);

    if (sorted.length === 0 || sorted[0][1] === 0) {
      // No match found - return default
      return {
        id: 'handyman',
        confidence: 0.3,
        alternatives: [],
      };
    }

    const topScore = sorted[0][1];
    const confidence = Math.min(topScore, 1);

    return {
      id: sorted[0][0],
      confidence,
      alternatives: sorted.slice(1, 3).map(([id, score]) => ({
        id,
        confidence: Math.min(score, 1),
      })),
    };
  }

  // ─── Subcategory Classification ───────────────────────────────
  private async classifySubcategory(
    text: string,
    entities: ExtractedEntities,
    categoryCode: string
  ): Promise<Classification> {
    const scores: Map<string, number> = new Map();

    // Filter subcategories for this category
    const relevantSubcategories = [...this.subcategoryKeywords.entries()]
      .filter(([code]) => code.startsWith(categoryCode));

    for (const [code, keywords] of relevantSubcategories) {
      let score = 0;
      for (const keyword of keywords) {
        if (text.includes(keyword.toLowerCase())) {
          score += 1;
        }
      }
      const normalizedScore = keywords.length > 0 ? score / keywords.length : 0;
      scores.set(code, normalizedScore);
    }

    const sorted = [...scores.entries()].sort((a, b) => b[1] - a[1]);

    if (sorted.length === 0 || sorted[0][1] === 0) {
      return {
        id: `${categoryCode}_repair`, // Default to repair subcategory
        confidence: 0.3,
        alternatives: [],
      };
    }

    return {
      id: sorted[0][0],
      confidence: Math.min(sorted[0][1], 1),
      alternatives: sorted.slice(1, 3).map(([id, score]) => ({
        id,
        confidence: Math.min(score, 1),
      })),
    };
  }

  // ─── Problem Type Detection ───────────────────────────────────
  private detectProblemType(text: string, language: Language): ProblemType {
    const scores: Map<ProblemType, number> = new Map();

    for (const [type, langKeywords] of Object.entries(PROBLEM_TYPE_KEYWORDS)) {
      const keywords = langKeywords[language] || [];
      let score = 0;
      for (const keyword of keywords) {
        if (text.includes(keyword.toLowerCase())) {
          score += 1;
        }
      }
      scores.set(type as ProblemType, score);
    }

    const sorted = [...scores.entries()].sort((a, b) => b[1] - a[1]);

    if (sorted[0][1] > 0) {
      return sorted[0][0];
    }

    // Default to REPAIR
    return 'REPAIR';
  }

  // ─── Urgency Assessment ───────────────────────────────────────
  private assessUrgency(
    text: string,
    language: Language,
    problemType: ProblemType
  ): UrgencyAssessment {
    let score = 0.3; // Default: low
    const factors: string[] = [];

    // Check explicit urgency markers
    for (const [level, langKeywords] of Object.entries(URGENCY_KEYWORDS)) {
      const keywords = langKeywords[language] || [];
      for (const keyword of keywords) {
        if (text.includes(keyword.toLowerCase())) {
          const levelScore = {
            CRITICAL: 1.0,
            HIGH: 0.75,
            MEDIUM: 0.5,
            LOW: 0.25,
            SCHEDULED: 0.2,
          }[level] || 0.3;

          if (levelScore > score) {
            score = levelScore;
            factors.push(keyword);
          }
        }
      }
    }

    // Check for dangerous keywords (boost urgency)
    const dangerousKeywords = [
      'затопило', 'потоп', 'горит', 'пожар', 'дым', 'искры',
      'הצפה', 'שריפה', 'עשן',
      'flooding', 'fire', 'smoke', 'sparks',
    ];

    for (const keyword of dangerousKeywords) {
      if (text.includes(keyword.toLowerCase())) {
        score = Math.max(score, 0.9);
        factors.push(`dangerous:${keyword}`);
      }
    }

    // Boost by problem type (repairs are usually more urgent)
    if (problemType === 'REPAIR') {
      score = Math.min(1, score + 0.1);
      factors.push('problem_type:repair');
    }

    // Convert score to level
    let level: UrgencyLevel;
    if (score >= 0.9) level = 'CRITICAL';
    else if (score >= 0.7) level = 'HIGH';
    else if (score >= 0.5) level = 'MEDIUM';
    else if (score >= 0.3) level = 'LOW';
    else level = 'SCHEDULED';

    return { level, score, factors };
  }

  // ─── Scale Extraction ─────────────────────────────────────────
  private extractScale(text: string, entities: ExtractedEntities): ScaleInfo {
    if (entities.quantities.length === 0) {
      return {
        quantity: 1,
        unit: 'unit',
        scale: 'SMALL',
        estimatedDuration: null,
        isProject: false,
      };
    }

    const mainQuantity = entities.quantities[0];
    const quantity = mainQuantity.value;

    // Determine scale
    let scale: TaskScale;
    if (quantity <= 2) scale = 'SMALL';
    else if (quantity <= 5) scale = 'MEDIUM';
    else if (quantity <= 20) scale = 'LARGE';
    else scale = 'PROJECT';

    // Check for project markers
    const projectMarkers = [
      'проект', 'ремонт квартиры', 'под ключ', 'полный ремонт',
      'פרויקט', 'שיפוץ דירה',
      'project', 'full renovation', 'complete',
    ];
    const isProject = scale === 'PROJECT' ||
      projectMarkers.some(marker => text.includes(marker.toLowerCase()));

    // Estimate duration based on scale
    const durationEstimates: Record<TaskScale, number> = {
      SMALL: 1,
      MEDIUM: 3,
      LARGE: 8,
      PROJECT: 40,
    };

    return {
      quantity,
      unit: mainQuantity.unit,
      scale,
      estimatedDuration: durationEstimates[scale],
      isProject,
    };
  }

  // ─── Client Type Hint Detection ───────────────────────────────
  private detectClientTypeHint(text: string, language: Language): ClientType | undefined {
    const markers: Record<ClientType, string[]> = {
      PRIVATE: ['квартира', 'дома', 'לבית', 'apartment', 'home'],
      LANDLORD: ['сдаю', 'квартирант', 'שוכר', 'tenant', 'rental'],
      CONTRACTOR: ['субподряд', 'קבלן משנה', 'subcontractor'],
      BUSINESS: ['офис', 'магазин', 'ресторан', 'משרד', 'חנות', 'office', 'store'],
      MANAGEMENT: ['управляющая', 'несколько объектов', 'ניהול נכסים', 'property management'],
      ENTERPRISE: ['компания', 'корпорат', 'חברה', 'company', 'corporate'],
    };

    for (const [type, keywords] of Object.entries(markers)) {
      for (const keyword of keywords) {
        if (text.includes(keyword.toLowerCase())) {
          return type as ClientType;
        }
      }
    }

    return undefined;
  }

  // ─── Completeness Check ───────────────────────────────────────
  private checkCompleteness(data: {
    category: Classification;
    subcategory: Classification;
    problemType: ProblemType;
    urgency: UrgencyAssessment;
    scale: ScaleInfo;
    entities: ExtractedEntities;
  }): CompletenessInfo {
    const missing: string[] = [];
    const optional: string[] = [];
    let score = 0;

    // Category - required
    if (data.category.confidence >= 0.5) {
      score += 0.3;
    } else {
      missing.push('category');
    }

    // Problem description - check if we have any service keywords
    if (data.entities.serviceKeywords.length > 0 || data.entities.problemKeywords.length > 0) {
      score += 0.3;
    } else {
      missing.push('problem_description');
    }

    // Urgency - optional but good to have
    if (data.urgency.factors.length > 0) {
      score += 0.1;
    } else {
      optional.push('urgency');
    }

    // Scale - optional
    if (data.scale.quantity > 1) {
      score += 0.1;
    } else {
      optional.push('scale');
    }

    // Location - check entities
    if (data.entities.locations.length > 0) {
      score += 0.1;
    } else {
      optional.push('location');
    }

    // Time - check entities
    if (data.entities.times.length > 0) {
      score += 0.1;
    } else {
      optional.push('preferred_time');
    }

    return { score, missing, optional };
  }

  // ─── Generate Clarification Questions ─────────────────────────
  private generateClarifications(
    missing: string[],
    language: Language
  ): ClarificationQuestion[] {
    const questions: ClarificationQuestion[] = [];

    const questionMap: Record<string, ClarificationQuestion> = {
      category: {
        field: 'category',
        question: 'What type of service do you need?',
        questionRu: 'Какой тип услуги вам нужен?',
        questionHe: 'איזה סוג שירות אתה צריך?',
        options: [
          { value: 'plumbing', labelRu: 'Сантехника', labelHe: 'אינסטלציה' },
          { value: 'electrical', labelRu: 'Электрика', labelHe: 'חשמל' },
          { value: 'ac', labelRu: 'Кондиционеры', labelHe: 'מיזוג אוויר' },
          { value: 'handyman', labelRu: 'Мелкий ремонт', labelHe: 'עבודות קטנות' },
        ],
      },
      problem_description: {
        field: 'problem_description',
        question: 'Can you describe the problem in more detail?',
        questionRu: 'Можете подробнее описать проблему?',
        questionHe: 'האם תוכל לתאר את הבעיה בפירוט?',
      },
      location: {
        field: 'location',
        question: 'Where is the work location?',
        questionRu: 'Где находится место работы?',
        questionHe: 'היכן מיקום העבודה?',
      },
    };

    for (const field of missing) {
      if (questionMap[field]) {
        questions.push(questionMap[field]);
      }
    }

    return questions;
  }

  // ─── Calculate Overall Confidence ─────────────────────────────
  private calculateOverallConfidence(data: {
    category: Classification;
    subcategory: Classification;
    urgency: UrgencyAssessment;
  }): number {
    // Weighted average
    const categoryWeight = 0.5;
    const subcategoryWeight = 0.3;
    const urgencyWeight = 0.2;

    const urgencyConfidence = data.urgency.factors.length > 0 ? 0.8 : 0.5;

    return (
      data.category.confidence * categoryWeight +
      data.subcategory.confidence * subcategoryWeight +
      urgencyConfidence * urgencyWeight
    );
  }

  // ─── Learn from User Corrections ──────────────────────────────
  async learnFromCorrection(
    taskId: string,
    predictedCategory: string,
    actualCategory: string
  ): Promise<void> {
    if (predictedCategory === actualCategory) return;

    try {
      // Log correction for ML training
      await db.mLEvent.create({
        data: {
          eventType: 'NLP_CATEGORY_CORRECTED',
          taskId,
          data: {
            predicted: predictedCategory,
            actual: actualCategory,
          },
        },
      });

      console.log(`NLP Correction logged: ${predictedCategory} -> ${actualCategory}`);

      // TODO: In the future, update keyword weights based on corrections
      // This would require tracking which keywords led to the wrong prediction
    } catch (error) {
      console.error('Failed to log NLP correction:', error);
    }
  }
}

// ═══════════════════════════════════════════════════════════════
// SINGLETON EXPORT
// ═══════════════════════════════════════════════════════════════

export const nlpEngine = new NLPEngine();
