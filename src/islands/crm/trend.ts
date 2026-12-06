/**
 * Trend and small-bucket helpers for the CRM screens. The database applies the same rules (crm.trend, crm.fold in
 * the CRM statistics migration); tests/unit/crm-trend.test.ts pins both to the numbers in contract.ts.
 */
import { K_ANONYMITY_FLOOR, OTHER_BUCKET_KEY, TREND_FLAT_BAND_PCT, type Bucket, type Trend } from './contract';

/**
 * This window against the one before it. Both windows are `windowDays` long. Under TREND_FLAT_BAND_PCT percent
 * either way is flat. An earlier value of 0 with a later value above 0 is "up" with no percentage.
 */
export function computeTrend(current: number, previous: number, windowDays: number): Trend | null {
  if (!Number.isFinite(current) || !Number.isFinite(previous) || previous < 0 || current < 0) return null;
  const compared_to = `previous ${windowDays} days`;
  if (previous === 0) {
    return current === 0
      ? { direction: 'flat', pct: 0, window_days: windowDays, compared_to }
      : { direction: 'up', pct: null, window_days: windowDays, compared_to };
  }
  const pct = Math.round(((current - previous) / previous) * 1000) / 10;
  const direction = Math.abs(pct) < TREND_FLAT_BAND_PCT ? 'flat' : pct > 0 ? 'up' : 'down';
  return { direction, pct, window_days: windowDays, compared_to };
}

/** Plain-words trend for a screen, e.g. "up 12.5% on the previous 30 days". */
export function describeTrend(trend: Trend | null): string {
  if (!trend) return 'no comparison yet';
  if (trend.direction === 'flat') return `about the same as the ${trend.compared_to}`;
  if (trend.pct === null) return `up from none in the ${trend.compared_to}`;
  return `${trend.direction} ${Math.abs(trend.pct)}% on the ${trend.compared_to}`;
}

/**
 * Folds every bucket under `floor` into one "Other" bucket, sorts the rest largest first, and keeps "Other" last.
 * Mirrors the database; use it only for lists the screen builds itself (the database already folds its own).
 * If the folded total would itself be under the floor it is still shown as one number, never split back out.
 */
export function foldSmallBuckets(
  rows: ReadonlyArray<{ key: string; label: string; value: number }>,
  floor: number = K_ANONYMITY_FLOOR,
): { buckets: Bucket[]; total: number; folded: number } {
  const total = rows.reduce((sum, row) => sum + row.value, 0);
  const kept = rows.filter((row) => row.value >= floor).sort((a, b) => b.value - a.value || a.key.localeCompare(b.key));
  const small = rows.filter((row) => row.value < floor);
  const other = small.reduce((sum, row) => sum + row.value, 0);
  const share = (value: number) => (total === 0 ? 0 : Math.round((value / total) * 1000) / 10);
  const buckets: Bucket[] = kept.map((row) => ({ key: row.key, label: row.label, value: row.value, share: share(row.value) }));
  if (small.length > 0) buckets.push({ key: OTHER_BUCKET_KEY, label: 'Other', value: other, share: share(other) });
  return { buckets, total, folded: small.length };
}
