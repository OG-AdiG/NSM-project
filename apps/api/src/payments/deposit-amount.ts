/** Kwota zadatku — spójna z @nsm/shared estimateDepositPln */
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
