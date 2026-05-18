// ═══════════════════════════════════════════════════════════════
// CONNECTOR 2036 — PRICER ENGINE
// Динамическое ценообразование с модификаторами
// ═══════════════════════════════════════════════════════════════

import type {
  IPricerEngine,
  PriceInput,
  PriceResult,
  PriceModifier,
  PriceBounds,
  PriceBreakdown,
  ScaleInfo,
} from '../types';
import type { UrgencyLevel, ClientType } from '@prisma/client';
import { db } from '@/lib/db';
import { URGENCY_PRICE_MODIFIERS } from '../types';

// ═══════════════════════════════════════════════════════════════
// CONSTANTS
// ═══════════════════════════════════════════════════════════════

// Service fee rates by client type
const SERVICE_FEE_RATES: Record<ClientType, number> = {
  PRIVATE: 0.10,      // 10%
  LANDLORD: 0.09,     // 9%
  CONTRACTOR: 0.08,   // 8%
  BUSINESS: 0.08,     // 8%
  MANAGEMENT: 0.07,   // 7%
  ENTERPRISE: 0.05,   // 5%
};

// Time modifiers (evening, weekend)
const TIME_MODIFIERS = {
  EVENING: 1.15,    // After 18:00
  NIGHT: 1.30,      // After 21:00
  WEEKEND: 1.10,    // Friday after 14:00, Saturday
  HOLIDAY: 1.25,    // Israeli holidays
};

// Default price bounds
const DEFAULT_BOUNDS: PriceBounds = {
  min: 100,
  max: 5000,
};

// ═══════════════════════════════════════════════════════════════
// PRICER ENGINE IMPLEMENTATION
// ═══════════════════════════════════════════════════════════════

export class PricerEngine implements IPricerEngine {
  private learnedPrices: Map<string, number> = new Map();
  private demandCache: Map<string, { value: number; timestamp: Date }> = new Map();

  // ─── Main Price Calculation ───────────────────────────────────
  async calculatePrice(input: PriceInput): Promise<PriceResult> {
    const { task, client, context } = input;

    // Step 1: Get base price
    const basePrice = await this.getBasePrice(
      task.categoryCode,
      task.subcategoryCode
    );

    // Step 2: Apply modifiers
    const modifiers: PriceModifier[] = [];
    let finalPrice = basePrice;

    // Urgency modifier
    const urgencyMod = this.getUrgencyModifier(task.urgency);
    if (urgencyMod !== 1) {
      modifiers.push({
        type: 'urgency',
        factor: urgencyMod,
        reason: `urgency_${task.urgency}`,
        description: this.getUrgencyDescription(task.urgency, urgencyMod),
      });
      finalPrice *= urgencyMod;
    }

    // Scale modifier
    if (task.scale.quantity > 1) {
      const scaleMod = this.getScaleModifier(task.scale);
      modifiers.push({
        type: 'scale',
        factor: scaleMod,
        reason: `quantity_${task.scale.quantity}`,
        description: `${task.scale.quantity} ${task.scale.unit} (volume discount applied)`,
      });
      finalPrice *= scaleMod;
    }

    // Location modifier
    const locationMod = await this.getLocationModifier(task.cityCode);
    if (locationMod !== 1) {
      modifiers.push({
        type: 'location',
        factor: locationMod,
        reason: `location_${task.cityCode}`,
        description: locationMod > 1 ? 'Premium location' : 'Standard location',
      });
      finalPrice *= locationMod;
    }

    // Time modifier (evening, weekend)
    const timeMod = this.getTimeModifier(task.preferredDate);
    if (timeMod !== 1) {
      modifiers.push({
        type: 'time',
        factor: timeMod,
        reason: 'time_premium',
        description: this.getTimeDescription(task.preferredDate, timeMod),
      });
      finalPrice *= timeMod;
    }

    // Demand/supply modifier
    const demandMod = await this.getDemandSupplyModifier(
      task.categoryCode,
      task.cityCode,
      context?.timestamp
    );
    if (demandMod !== 1) {
      modifiers.push({
        type: 'demand',
        factor: demandMod,
        reason: demandMod > 1 ? 'high_demand' : 'low_demand',
        description: demandMod > 1 ? 'High demand period' : 'Low demand period',
      });
      finalPrice *= demandMod;
    }

    // Complexity modifier
    if (task.complexity && task.complexity > 50) {
      const complexityMod = 1 + (task.complexity - 50) / 100;
      modifiers.push({
        type: 'complexity',
        factor: complexityMod,
        reason: `complexity_${task.complexity}`,
        description: 'Complex task requiring additional expertise',
      });
      finalPrice *= complexityMod;
    }

    // Step 3: Apply bounds
    const bounds = await this.getPriceBounds(task.categoryCode, task.subcategoryCode);
    finalPrice = Math.max(bounds.min, Math.min(bounds.max, finalPrice));

    // Step 4: Calculate service fee
    const serviceFeeRate = this.getServiceFeeRate(client.clientType);
    const serviceFee = finalPrice * serviceFeeRate;

    // Step 5: Calculate total
    const totalPrice = finalPrice + serviceFee;

    // Step 6: Generate breakdown
    const breakdown = this.generateBreakdown(basePrice, modifiers, serviceFee, serviceFeeRate);

    // Step 7: Calculate confidence
    const confidence = this.calculateConfidence(basePrice, modifiers);

    return {
      basePrice: Math.round(basePrice),
      modifiers,
      finalPrice: Math.round(finalPrice),
      serviceFee: Math.round(serviceFee),
      totalPrice: Math.round(totalPrice),
      currency: 'ILS',
      breakdown,
      confidence,
    };
  }

  // ─── Get Base Price ───────────────────────────────────────────
  async getBasePrice(
    categoryCode: string,
    subcategoryCode?: string
  ): Promise<number> {
    // Try learned price first
    const key = subcategoryCode || categoryCode;
    const learnedPrice = this.learnedPrices.get(key);
    if (learnedPrice) {
      return learnedPrice;
    }

    // Try subcategory price from DB
    if (subcategoryCode) {
      const subcategory = await db.subcategory.findUnique({
        where: { code: subcategoryCode },
      });
      if (subcategory?.basePrice) {
        return subcategory.basePrice;
      }
    }

    // Fall back to category price
    const category = await db.category.findUnique({
      where: { code: categoryCode },
    });

    return category?.basePrice || 200; // Default 200 ILS
  }

  // ─── Update Learned Price ─────────────────────────────────────
  async updateLearnedPrice(categoryCode: string, price: number): Promise<void> {
    // Exponential moving average
    const currentPrice = this.learnedPrices.get(categoryCode) || price;
    const alpha = 0.1; // Learning rate
    const newPrice = alpha * price + (1 - alpha) * currentPrice;

    this.learnedPrices.set(categoryCode, newPrice);

    // Log for ML training
    try {
      await db.mLEvent.create({
        data: {
          eventType: 'NLP_PARSE_FEEDBACK', // Reusing event type for price feedback
          data: {
            type: 'price_update',
            categoryCode,
            actualPrice: price,
            learnedPrice: newPrice,
          },
        },
      });
    } catch (error) {
      console.error('Failed to log price update:', error);
    }
  }

  // ─── Get Urgency Modifier ─────────────────────────────────────
  private getUrgencyModifier(urgency: UrgencyLevel): number {
    return URGENCY_PRICE_MODIFIERS[urgency] || 1.0;
  }

  private getUrgencyDescription(urgency: UrgencyLevel, modifier: number): string {
    const descriptions: Record<UrgencyLevel, string> = {
      CRITICAL: 'Emergency service (+30%)',
      HIGH: 'Same-day service (+15%)',
      MEDIUM: 'Standard timing',
      LOW: 'Flexible timing',
      SCHEDULED: 'Pre-scheduled (-5%)',
    };
    return descriptions[urgency] || 'Standard timing';
  }

  // ─── Get Scale Modifier (Volume Discount) ─────────────────────
  private getScaleModifier(scale: ScaleInfo): number {
    const quantity = scale.quantity;

    // Formula: quantity^0.85 (diminishing per-unit cost)
    // e.g., 2 units = 1.8x (not 2x), 5 units = 3.6x (not 5x)
    const multiplier = Math.pow(quantity, 0.85);

    return multiplier;
  }

  // ─── Get Location Modifier ────────────────────────────────────
  private async getLocationModifier(cityCode?: string): Promise<number> {
    if (!cityCode) return 1.0;

    try {
      const city = await db.city.findUnique({
        where: { code: cityCode },
      });
      return city?.priceModifier || 1.0;
    } catch (error) {
      return 1.0;
    }
  }

  // ─── Get Time Modifier ────────────────────────────────────────
  private getTimeModifier(preferredDate?: Date): number {
    if (!preferredDate) return 1.0;

    const hour = preferredDate.getHours();
    const day = preferredDate.getDay();

    // Weekend (Friday after 14:00 and Saturday in Israel)
    if (day === 5 && hour >= 14) return TIME_MODIFIERS.WEEKEND;
    if (day === 6) return TIME_MODIFIERS.WEEKEND;

    // Night
    if (hour >= 21 || hour < 6) return TIME_MODIFIERS.NIGHT;

    // Evening
    if (hour >= 18) return TIME_MODIFIERS.EVENING;

    return 1.0;
  }

  private getTimeDescription(preferredDate: Date | undefined, modifier: number): string {
    if (!preferredDate) return '';

    const hour = preferredDate.getHours();
    const day = preferredDate.getDay();

    if (day === 5 && hour >= 14) return 'Friday afternoon (+10%)';
    if (day === 6) return 'Saturday service (+10%)';
    if (hour >= 21 || hour < 6) return 'Night service (+30%)';
    if (hour >= 18) return 'Evening service (+15%)';

    return '';
  }

  // ─── Get Demand/Supply Modifier ───────────────────────────────
  private async getDemandSupplyModifier(
    categoryCode: string,
    cityCode?: string,
    timestamp?: Date
  ): Promise<number> {
    // Check cache
    const cacheKey = `${categoryCode}_${cityCode || 'all'}`;
    const cached = this.demandCache.get(cacheKey);
    const now = timestamp || new Date();

    if (cached && now.getTime() - cached.timestamp.getTime() < 15 * 60 * 1000) {
      return cached.value;
    }

    try {
      // Count recent open jobs (demand)
      const recentJobs = await db.job.count({
        where: {
          state: 'OPEN',
          ...(categoryCode ? { category: { code: categoryCode } } : {}),
          ...(cityCode ? { cityCode } : {}),
          createdAt: { gte: new Date(now.getTime() - 24 * 60 * 60 * 1000) },
        },
      });

      // Count available workers (supply)
      const availableWorkers = await db.worker.count({
        where: {
          status: 'IDLE',
          isOnline: true,
          skills: { has: categoryCode },
        },
      });

      // Calculate demand/supply ratio
      const ratio = availableWorkers > 0 ? recentJobs / availableWorkers : 1;

      // Convert to modifier (0.9 to 1.2)
      let modifier = 1.0;
      if (ratio > 2) modifier = 1.20;       // High demand
      else if (ratio > 1.5) modifier = 1.15;
      else if (ratio > 1) modifier = 1.10;
      else if (ratio < 0.3) modifier = 0.95; // Low demand
      else if (ratio < 0.5) modifier = 0.90;

      // Cache result
      this.demandCache.set(cacheKey, { value: modifier, timestamp: now });

      return modifier;
    } catch (error) {
      console.error('Failed to calculate demand modifier:', error);
      return 1.0;
    }
  }

  // ─── Get Price Bounds ─────────────────────────────────────────
  private async getPriceBounds(
    categoryCode: string,
    subcategoryCode?: string
  ): Promise<PriceBounds> {
    try {
      const category = await db.category.findUnique({
        where: { code: categoryCode },
      });

      if (category) {
        return {
          min: category.minPrice,
          max: category.maxPrice,
        };
      }
    } catch (error) {
      console.error('Failed to get price bounds:', error);
    }

    return DEFAULT_BOUNDS;
  }

  // ─── Get Service Fee Rate ─────────────────────────────────────
  private getServiceFeeRate(clientType: ClientType): number {
    return SERVICE_FEE_RATES[clientType] || 0.10;
  }

  // ─── Generate Breakdown ───────────────────────────────────────
  private generateBreakdown(
    basePrice: number,
    modifiers: PriceModifier[],
    serviceFee: number,
    serviceFeeRate: number
  ): PriceBreakdown {
    const lines: PriceBreakdown['lines'] = [
      { label: 'Base price', amount: Math.round(basePrice) },
    ];

    let runningTotal = basePrice;

    for (const mod of modifiers) {
      const modAmount = runningTotal * (mod.factor - 1);
      lines.push({
        label: mod.description || mod.reason,
        amount: Math.round(modAmount),
        isModifier: true,
      });
      runningTotal *= mod.factor;
    }

    lines.push({
      label: `Service fee (${Math.round(serviceFeeRate * 100)}%)`,
      amount: Math.round(serviceFee),
    });

    return { lines };
  }

  // ─── Calculate Confidence ─────────────────────────────────────
  private calculateConfidence(
    basePrice: number,
    modifiers: PriceModifier[]
  ): number {
    // Base confidence from learned price
    const hasLearnedPrice = this.learnedPrices.size > 0;
    let confidence = hasLearnedPrice ? 0.8 : 0.6;

    // Reduce confidence for many modifiers
    confidence -= modifiers.length * 0.05;

    // Reduce confidence for high total modifier
    const totalModifier = modifiers.reduce((acc, m) => acc * m.factor, 1);
    if (totalModifier > 1.5) confidence -= 0.1;
    if (totalModifier > 2) confidence -= 0.1;

    return Math.max(0.3, Math.min(0.95, confidence));
  }
}

// ═══════════════════════════════════════════════════════════════
// SINGLETON EXPORT
// ═══════════════════════════════════════════════════════════════

export const pricerEngine = new PricerEngine();
