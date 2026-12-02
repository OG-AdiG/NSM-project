import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { estimateTattooPrice, EstimateInput } from './estimate';
import {
  DEFAULT_PRICING_PARAMS,
  DEFAULT_STYLE_MULTIPLIERS,
  parseStyleMultipliers,
  PricingParams,
} from './pricing-params';

@Injectable()
export class PricingService {
  constructor(private readonly prisma: PrismaService) {}

  async ensureDefaults() {
    const existing = await this.prisma.pricingSettings.findUnique({ where: { id: 'default' } });
    if (existing) return existing;
    return this.prisma.pricingSettings.create({
      data: {
        id: 'default',
        styleMultipliers: DEFAULT_STYLE_MULTIPLIERS,
      },
    });
  }

  async getParams(): Promise<PricingParams> {
    const row = await this.ensureDefaults();
    return {
      sizeBaseSmall: row.sizeBaseSmall,
      sizeBaseMedium: row.sizeBaseMedium,
      sizeBaseLarge: row.sizeBaseLarge,
      sizeBaseSleeve: row.sizeBaseSleeve,
      sizeBaseDefault: row.sizeBaseDefault,
      colorMult: row.colorMult,
      styleMultipliers: parseStyleMultipliers(row.styleMultipliers),
      partHardMult: row.partHardMult,
      partLargeMult: row.partLargeMult,
      sessionsHighPln: row.sessionsHighPln,
      sessionsMidPln: row.sessionsMidPln,
    };
  }

  async getPublicSettings() {
    const params = await this.getParams();
    const row = await this.prisma.pricingSettings.findUniqueOrThrow({ where: { id: 'default' } });
    return { ...params, updatedAt: row.updatedAt.toISOString() };
  }

  async updateSettings(data: Partial<PricingParams>) {
    await this.ensureDefaults();
    const updated = await this.prisma.pricingSettings.update({
      where: { id: 'default' },
      data: {
        ...(data.sizeBaseSmall != null ? { sizeBaseSmall: data.sizeBaseSmall } : {}),
        ...(data.sizeBaseMedium != null ? { sizeBaseMedium: data.sizeBaseMedium } : {}),
        ...(data.sizeBaseLarge != null ? { sizeBaseLarge: data.sizeBaseLarge } : {}),
        ...(data.sizeBaseSleeve != null ? { sizeBaseSleeve: data.sizeBaseSleeve } : {}),
        ...(data.sizeBaseDefault != null ? { sizeBaseDefault: data.sizeBaseDefault } : {}),
        ...(data.colorMult != null ? { colorMult: data.colorMult } : {}),
        ...(data.styleMultipliers != null
          ? { styleMultipliers: parseStyleMultipliers(data.styleMultipliers) }
          : {}),
        ...(data.partHardMult != null ? { partHardMult: data.partHardMult } : {}),
        ...(data.partLargeMult != null ? { partLargeMult: data.partLargeMult } : {}),
        ...(data.sessionsHighPln != null ? { sessionsHighPln: data.sessionsHighPln } : {}),
        ...(data.sessionsMidPln != null ? { sessionsMidPln: data.sessionsMidPln } : {}),
      },
    });
    return {
      ...updated,
      styleMultipliers: parseStyleMultipliers(updated.styleMultipliers),
      updatedAt: updated.updatedAt.toISOString(),
    };
  }

  async estimate(input: EstimateInput) {
    const params = await this.getParams();
    return estimateTattooPrice(input, params);
  }

  /** Fallback synchroniczny (np. gdy DB niedostępna w teście) */
  estimateWithDefaults(input: EstimateInput) {
    return estimateTattooPrice(input, DEFAULT_PRICING_PARAMS);
  }
}
