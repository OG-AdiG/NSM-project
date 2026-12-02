/** Wspólne stałe / typy używane przez API i web. */

export const SUBMISSION_STATUSES = [
  'NEW',
  'QUOTED',
  'ACCEPTED',
  'COMPLETED',
  'REJECTED',
  'CANCELLED',
] as const;

export type SubmissionStatus = (typeof SUBMISSION_STATUSES)[number];

export const SUBMISSION_STATUS_LABELS: Record<SubmissionStatus, string> = {
  NEW: 'Nowe',
  QUOTED: 'Wycenione',
  ACCEPTED: 'Zaakceptowane',
  COMPLETED: 'Zrealizowane',
  REJECTED: 'Odrzucone',
  CANCELLED: 'Anulowane',
};

export const USER_ROLES = ['CLIENT', 'ARTIST', 'ADMIN'] as const;

export type UserRole = (typeof USER_ROLES)[number];

/**
 * Przejścia przez ogólny PATCH /status.
 * Wycena (→ QUOTED) i odrzucenie (→ REJECTED) idą osobnymi endpointami z kwotą / powodem.
 */
export const SUBMISSION_STATUS_TRANSITIONS: Record<
  UserRole,
  Partial<Record<SubmissionStatus, readonly SubmissionStatus[]>>
> = {
  CLIENT: {
    NEW: ['CANCELLED'],
    QUOTED: ['ACCEPTED', 'CANCELLED'],
  },
  ARTIST: {
    ACCEPTED: ['COMPLETED'],
  },
  ADMIN: {
    NEW: ['CANCELLED'],
    QUOTED: ['ACCEPTED', 'CANCELLED'],
    ACCEPTED: ['COMPLETED', 'CANCELLED'],
    REJECTED: ['NEW'],
    CANCELLED: ['NEW'],
  },
};

export function allowedSubmissionStatuses(
  role: UserRole,
  current: SubmissionStatus,
): SubmissionStatus[] {
  return [...(SUBMISSION_STATUS_TRANSITIONS[role][current] ?? [])];
}

export function canEditSubmissionPhotos(status: SubmissionStatus): boolean {
  return status === 'NEW';
}

/** Soft-delete → archiwum — tylko admin, tylko aktywne */
export function canArchiveSubmission(
  role: UserRole,
  _status: SubmissionStatus,
  isArchived = false,
): boolean {
  return role === 'ADMIN' && !isArchived;
}

/** Trwałe usunięcie — tylko admin i tylko z archiwum */
export function canHardDeleteSubmission(
  role: UserRole,
  _status: SubmissionStatus,
  isArchived = false,
): boolean {
  return role === 'ADMIN' && isArchived;
}

export function canDeleteSubmission(
  role: UserRole,
  status: SubmissionStatus,
  isArchived = false,
): boolean {
  return (
    canArchiveSubmission(role, status, isArchived) ||
    canHardDeleteSubmission(role, status, isArchived)
  );
}

export const COLOR_MODES = ['BLACK_GREY', 'COLOR'] as const;
export type ColorMode = (typeof COLOR_MODES)[number];

export const COLOR_MODE_LABELS: Record<ColorMode, string> = {
  BLACK_GREY: 'Czerń / szarość',
  COLOR: 'Kolor',
};

/** Propozycje do formularza (FR-07) – klient może też wpisać własną wartość */
export const BODY_PART_OPTIONS = [
  'przedramię',
  'ramię',
  'nadgarstek',
  'dłoń',
  'bark',
  'klatka piersiowa',
  'plecy',
  'żebra',
  'udo',
  'łydka',
  'kostka',
  'szyja',
  'za uchem',
] as const;

export const SIZE_OPTIONS = [
  'mały (do 5 cm)',
  'średni (5–15 cm)',
  'duży (powyżej 15 cm)',
  'rękaw / większa powierzchnia',
] as const;

export const STYLE_OPTIONS = [
  'fineline',
  'minimal',
  'botaniczny',
  'realizm',
  'tradycyjny',
  'neotradicional',
  'blackwork',
  'geometryczny',
  'napis / litering',
  'inny',
] as const;

export const AUTH_ROUTES = {
  register: '/rejestracja',
  login: '/logowanie',
  account: '/konto',
  verifyEmail: '/weryfikacja-email',
  forgotPassword: '/przypomnij-haslo',
  resetPassword: '/reset-hasla',
} as const;

/** Limity uploadu zdjęć referencyjnych (FR-08) */
export const REFERENCE_PHOTO = {
  maxFiles: 5,
  maxBytes: 5 * 1024 * 1024,
  allowedMimeTypes: ['image/jpeg', 'image/png', 'image/webp'] as const,
} as const;

/** Limity załączników w wątku wiadomości (projekty / akceptacja) */
export const MESSAGE_ATTACHMENT = {
  maxFiles: 5,
  maxBytes: 5 * 1024 * 1024,
  allowedMimeTypes: ['image/jpeg', 'image/png', 'image/webp'] as const,
} as const;

export const SESSION_STATUSES = [
  'AWAITING_DEPOSIT',
  'CONFIRMED',
  'COMPLETED',
  'CANCELLED',
  'NO_SHOW',
] as const;
export type SessionStatus = (typeof SESSION_STATUSES)[number];

export const SESSION_STATUS_LABELS: Record<SessionStatus, string> = {
  AWAITING_DEPOSIT: 'Oczekuje na zadatek',
  CONFIRMED: 'Potwierdzona',
  COMPLETED: 'Zakończona',
  CANCELLED: 'Anulowana',
  NO_SHOW: 'Nieobecność',
};

export const SESSION_TYPES = ['CONSULTATION', 'SESSION', 'TOUCH_UP'] as const;
export type SessionType = (typeof SESSION_TYPES)[number];

export const SESSION_TYPE_LABELS: Record<SessionType, string> = {
  CONSULTATION: 'Konsultacja',
  SESSION: 'Sesja',
  TOUCH_UP: 'Poprawka',
};

export const WEEKDAY_LABELS: Record<number, string> = {
  1: 'Poniedziałek',
  2: 'Wtorek',
  3: 'Środa',
  4: 'Czwartek',
  5: 'Piątek',
  6: 'Sobota',
  7: 'Niedziela',
};

/** Domyślna długość slotu (min) */
export const DEFAULT_SLOT_MINUTES = 120;

/**
 * Minimalny czas przed startem sesji (godziny), w którym klient może
 * samodzielnie zmienić / odwołać termin (FR-17, SC-4). Staff omija okno.
 */
export const DEFAULT_SESSION_CHANGE_MIN_HOURS = 48;

/** Czy od startu sesji dzieli nas ≥ okno godzin */
export function isWithinSessionChangeWindow(
  startsAt: Date | string,
  minHours = DEFAULT_SESSION_CHANGE_MIN_HOURS,
  now = new Date(),
): boolean {
  const start = typeof startsAt === 'string' ? new Date(startsAt) : startsAt;
  if (Number.isNaN(start.getTime())) return false;
  const safeHours =
    Number.isFinite(minHours) && minHours >= 0 ? minHours : DEFAULT_SESSION_CHANGE_MIN_HOURS;
  return start.getTime() - now.getTime() >= safeHours * 60 * 60 * 1000;
}

/** Status płatności zadatku (FR-19) */
export const DEPOSIT_PAYMENT_STATUSES = ['PENDING', 'PAID', 'EXPIRED', 'FAILED'] as const;
export type DepositPaymentStatus = (typeof DEPOSIT_PAYMENT_STATUSES)[number];

export const DEPOSIT_PAYMENT_STATUS_LABELS: Record<DepositPaymentStatus, string> = {
  PENDING: 'Oczekuje na wpłatę',
  PAID: 'Opłacony',
  EXPIRED: 'Wygasły',
  FAILED: 'Nieudany',
};

/** Kwota zadatku: max(min, round(cena × percent/100)); bez ceny → minimum */
export function estimateDepositPln(
  finalPricePln: number | null | undefined,
  percent = 30,
  minPln = 100,
): number {
  const safePercent = Number.isFinite(percent) && percent > 0 ? percent : 30;
  const safeMin = Number.isFinite(minPln) && minPln > 0 ? Math.round(minPln) : 100;
  if (finalPricePln == null || !Number.isFinite(finalPricePln) || finalPricePln <= 0) {
    return safeMin;
  }
  return Math.max(safeMin, Math.round((finalPricePln * safePercent) / 100));
}

/** Typy dokumentów sesji (FR-22 / FR-23) */
export const SESSION_DOCUMENT_TYPES = ['CONSENT', 'HEALTH_QUESTIONNAIRE'] as const;
export type SessionDocumentType = (typeof SESSION_DOCUMENT_TYPES)[number];

export const SESSION_DOCUMENT_TYPE_LABELS: Record<SessionDocumentType, string> = {
  CONSENT: 'Zgoda na zabieg',
  HEALTH_QUESTIONNAIRE: 'Ankieta zdrowotna',
};

export const SESSION_DOCUMENT_STATUSES = [
  'MISSING',
  'UPLOADED',
  'APPROVED',
  'REJECTED',
  'ON_SITE',
  'RECEIVED_ON_SITE',
] as const;
export type SessionDocumentStatus = (typeof SESSION_DOCUMENT_STATUSES)[number];

export const SESSION_DOCUMENT_STATUS_LABELS: Record<SessionDocumentStatus, string> = {
  MISSING: 'Brak',
  UPLOADED: 'Do weryfikacji',
  APPROVED: 'Zaakceptowane',
  REJECTED: 'Odrzucone',
  ON_SITE: 'Na miejscu',
  RECEIVED_ON_SITE: 'Odebrane na miejscu',
};

/** Aktualne wersje wzorów PDF (metadane FR-22) */
export const SESSION_DOCUMENT_TEMPLATE_VERSIONS: Record<SessionDocumentType, string> = {
  CONSENT: 'consent-v2026-01',
  HEALTH_QUESTIONNAIRE: 'health-questionnaire-v2026-01',
};

/** Limity uploadu podpisanych dokumentów sesji */
export const SESSION_DOCUMENT_FILE = {
  maxBytes: 10 * 1024 * 1024,
  allowedMimeTypes: ['application/pdf', 'image/jpeg', 'image/png'] as const,
} as const;

export type PriceEstimateInput = {
  size: string;
  style: string;
  colorMode: ColorMode;
  bodyPart: string;
};

export type PriceEstimate = {
  minPln: number;
  maxPln: number;
  suggestedSessions: number;
  breakdown: string[];
};

/** Parametry kalkulatora (FR-27) — domyślne + nadpisywane z API */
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

export const DEFAULT_PRICING_PARAMS: PricingParams = {
  sizeBaseSmall: 250,
  sizeBaseMedium: 450,
  sizeBaseLarge: 800,
  sizeBaseSleeve: 1200,
  sizeBaseDefault: 350,
  colorMult: 1.2,
  styleMultipliers: {
    realizm: 1.45,
    blackwork: 1.25,
    tradycyjny: 1.2,
    neotradicional: 1.2,
    fineline: 1.05,
    minimal: 1.05,
    botaniczny: 1.15,
    geometryczny: 1.15,
  },
  partHardMult: 1.15,
  partLargeMult: 1.1,
  sessionsHighPln: 1500,
  sessionsMidPln: 900,
};

/** Kalkulator widełek (FR-09) — parametry z FR-27 */
export function estimateTattooPrice(
  input: PriceEstimateInput,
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
  let matched: string | null = null;
  for (const [key, mult] of Object.entries(params.styleMultipliers)) {
    if (style.includes(key.toLowerCase())) {
      styleMult = mult;
      matched = key;
      break;
    }
  }
  if (!matched) {
    if (style.includes('neo') || style.includes('tradyc')) {
      styleMult = params.styleMultipliers.tradycyjny ?? 1.2;
      matched = 'tradycyjny/neo';
    } else if (style.includes('botanic') || style.includes('geometr')) {
      styleMult = params.styleMultipliers.botaniczny ?? 1.15;
      matched = 'botaniczny/geometryczny';
    }
  }
  if (matched && styleMult !== 1) breakdown.push(`Styl ${matched}: ×${styleMult}`);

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
