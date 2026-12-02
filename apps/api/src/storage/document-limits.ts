/** Limity uploadu dokumentów sesji (FR-22/23) — spójne z @nsm/shared SESSION_DOCUMENT_FILE */
export const SESSION_DOCUMENT_FILE = {
  maxBytes: 10 * 1024 * 1024,
  allowedMimeTypes: ['application/pdf', 'image/jpeg', 'image/png'] as const,
} as const;

export const SESSION_DOCUMENT_TEMPLATE_VERSIONS = {
  CONSENT: 'consent-v2026-01',
  HEALTH_QUESTIONNAIRE: 'health-questionnaire-v2026-01',
} as const;

export const SESSION_DOCUMENT_TYPE_LABELS: Record<string, string> = {
  CONSENT: 'Zgoda na zabieg',
  HEALTH_QUESTIONNAIRE: 'Ankieta zdrowotna',
};
