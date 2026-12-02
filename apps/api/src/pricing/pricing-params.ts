/** Domyślne parametry kalkulatora (FR-09 / FR-27) — spójne z @nsm/shared */
export type PricingParams = {
  sizeBaseSmall: number;
  sizeBaseMedium: number;
  sizeBaseLarge: number;
  sizeBaseSleeve: number;
  sizeBaseDefault: number;
  colorMult: number;
  styleMultipliers: Record<string, number>;
  partHardMult: number;
  partLargeMult: number;
  sessionsHighPln: number;
  sessionsMidPln: number;
};

export const DEFAULT_STYLE_MULTIPLIERS: Record<string, number> = {
  realizm: 1.45,
  blackwork: 1.25,
  tradycyjny: 1.2,
  neotradicional: 1.2,
  fineline: 1.05,
  minimal: 1.05,
  botaniczny: 1.15,
  geometryczny: 1.15,
};

export const DEFAULT_PRICING_PARAMS: PricingParams = {
  sizeBaseSmall: 250,
  sizeBaseMedium: 450,
  sizeBaseLarge: 800,
  sizeBaseSleeve: 1200,
  sizeBaseDefault: 350,
  colorMult: 1.2,
  styleMultipliers: { ...DEFAULT_STYLE_MULTIPLIERS },
  partHardMult: 1.15,
  partLargeMult: 1.1,
  sessionsHighPln: 1500,
  sessionsMidPln: 900,
};

export function parseStyleMultipliers(raw: unknown): Record<string, number> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ...DEFAULT_STYLE_MULTIPLIERS };
  }
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    const n = typeof v === 'number' ? v : Number(v);
    if (Number.isFinite(n) && n > 0) out[k.toLowerCase()] = n;
  }
  return Object.keys(out).length ? out : { ...DEFAULT_STYLE_MULTIPLIERS };
}
