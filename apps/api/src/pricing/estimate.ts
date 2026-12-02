/** Kalkulator FR-09 — parametry z FR-27 (PricingSettings) */
import { DEFAULT_PRICING_PARAMS, PricingParams } from './pricing-params';

export type EstimateInput = {
  size: string;
  style: string;
  colorMode: 'BLACK_GREY' | 'COLOR';
  bodyPart: string;
};

export type PriceEstimate = {
  minPln: number;
  maxPln: number;
  suggestedSessions: number;
  breakdown: string[];
};

export function estimateTattooPrice(
  input: EstimateInput,
  params: PricingParams = DEFAULT_PRICING_PARAMS,
): PriceEstimate {
  const size = input.size.toLowerCase();
  const style = input.style.toLowerCase();
  const part = input.bodyPart.toLowerCase();
  const breakdown: string[] = [];

  let base = params.sizeBaseDefault;
  if (size.includes('mały') || size.includes('do 5')) {
    base = params.sizeBaseSmall;
    breakdown.push(`Rozmiar mały: baza ${base} zł`);
  } else if (size.includes('średni') || size.includes('5–15') || size.includes('5-15')) {
    base = params.sizeBaseMedium;
    breakdown.push(`Rozmiar średni: baza ${base} zł`);
  } else if (size.includes('rękaw') || size.includes('większa')) {
    base = params.sizeBaseSleeve;
    breakdown.push(`Duża powierzchnia / rękaw: baza ${base} zł`);
  } else if (size.includes('duży') || size.includes('powyżej')) {
    base = params.sizeBaseLarge;
    breakdown.push(`Rozmiar duży: baza ${base} zł`);
  } else {
    breakdown.push(`Rozmiar niestandardowy: baza ${base} zł`);
  }

  let styleMult = 1;
  let matchedStyle: string | null = null;
  for (const [key, mult] of Object.entries(params.styleMultipliers)) {
    if (style.includes(key.toLowerCase())) {
      styleMult = mult;
      matchedStyle = key;
      break;
    }
  }
  // legacy aliases
  if (matchedStyle == null) {
    if (style.includes('neo') || style.includes('tradyc')) {
      styleMult = params.styleMultipliers.tradycyjny ?? params.styleMultipliers.neotradicional ?? 1.2;
      matchedStyle = 'tradycyjny/neo';
    } else if (style.includes('botanic') || style.includes('geometr')) {
      styleMult =
        params.styleMultipliers.botaniczny ?? params.styleMultipliers.geometryczny ?? 1.15;
      matchedStyle = 'botaniczny/geometryczny';
    }
  }
  if (matchedStyle && styleMult !== 1) {
    breakdown.push(`Styl ${matchedStyle}: ×${styleMult}`);
  }

  const colorMult = input.colorMode === 'COLOR' ? params.colorMult : 1;
  if (input.colorMode === 'COLOR') breakdown.push(`Kolor: ×${params.colorMult}`);
  else breakdown.push('Czerń/szarość: bez dopłaty');

  let partMult = 1;
  if (
    part.includes('żeb') ||
    part.includes('szyj') ||
    part.includes('uch') ||
    part.includes('dłoń') ||
    part.includes('kostk')
  ) {
    partMult = params.partHardMult;
    breakdown.push(`Miejsce trudniejsze technicznie: ×${params.partHardMult}`);
  } else if (part.includes('plec') || part.includes('klatk') || part.includes('udo')) {
    partMult = params.partLargeMult;
    breakdown.push(`Większa okolica: ×${params.partLargeMult}`);
  }

  const mid = Math.round(base * styleMult * colorMult * partMult);
  const minPln = Math.round((mid * 0.85) / 10) * 10;
  const maxPln = Math.round((mid * 1.25) / 10) * 10;
  const suggestedSessions =
    maxPln >= params.sessionsHighPln ? 3 : maxPln >= params.sessionsMidPln ? 2 : 1;

  return { minPln, maxPln, suggestedSessions, breakdown };
}
