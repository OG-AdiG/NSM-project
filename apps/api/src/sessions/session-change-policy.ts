/** Okno zmiany/odwołania (FR-17) — spójne z @nsm/shared DEFAULT_SESSION_CHANGE_MIN_HOURS */
export const DEFAULT_SESSION_CHANGE_MIN_HOURS = 48;

export function isWithinSessionChangeWindow(
  startsAt: Date,
  minHours = DEFAULT_SESSION_CHANGE_MIN_HOURS,
  now = new Date(),
): boolean {
  const safeHours =
    Number.isFinite(minHours) && minHours >= 0 ? minHours : DEFAULT_SESSION_CHANGE_MIN_HOURS;
  return startsAt.getTime() - now.getTime() >= safeHours * 60 * 60 * 1000;
}
