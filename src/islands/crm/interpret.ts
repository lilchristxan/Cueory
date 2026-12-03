/**
 * Plain-language reading of CRM numbers. Pure functions only (no React, no fetching) so every sentence is unit tested.
 * Counts only; nothing here ever sees a person.
 */

export type Period = 7 | 30 | 90;
export const PERIODS: readonly Period[] = Object.freeze([7, 30, 90] as const);

export type Direction = 'up' | 'down' | 'flat' | 'new' | 'unknown';

export interface Trend {
  direction: Direction;
  /** Whole-number percent change, absolute (18 for "up 18%"); null when it cannot be worked out. */
  percent: number | null;
  /** "↑", "↓", "→" or "·": never the only signal; `words` always says the same thing. */
  arrow: string;
  /** "up 18%", "down 4%", "no change", "new this period", "no earlier period to compare". */
  words: string;
}

/** A change under this share of the earlier number is called "no change". */
export const FLAT_BELOW = 0.005;

/** Compare this period with the one before it. `previous` null means the earlier period had no data at all. */
export function trendOf(current: number, previous: number | null | undefined): Trend {
  if (!Number.isFinite(current) || previous === null || previous === undefined || !Number.isFinite(previous)) {
    return { direction: 'unknown', percent: null, arrow: '·', words: 'no earlier period to compare' };
  }
  if (previous === 0) {
    return current === 0
      ? { direction: 'flat', percent: 0, arrow: '→', words: 'no change' }
      : { direction: 'new', percent: null, arrow: '↑', words: 'new this period' };
  }
  const change = (current - previous) / Math.abs(previous);
  if (Math.abs(change) < FLAT_BELOW) return { direction: 'flat', percent: 0, arrow: '→', words: 'no change' };
  const percent = Math.round(Math.abs(change) * 100);
  return change > 0
    ? { direction: 'up', percent, arrow: '↑', words: `up ${percent}%` }
    : { direction: 'down', percent, arrow: '↓', words: `down ${percent}%` };
}

export const periodPhrase = (days: Period): string => (days === 7 ? 'last week' : days === 30 ? 'the 30 days before' : 'the 90 days before');
export const periodLabel = (days: Period): string => (days === 7 ? 'last 7 days' : days === 30 ? 'last 30 days' : 'last 90 days');

const group = (n: number) => n.toLocaleString('en-US', { maximumFractionDigits: 0 });

/** 1,234 / 12.3k / 1.2m. Keeps one decimal only where it matters. */
export function formatCount(n: number | null | undefined): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return 'no data';
  const abs = Math.abs(n);
  if (abs < 10_000) return group(n);
  if (abs < 1_000_000) return `${trim(n / 1000)}k`;
  return `${trim(n / 1_000_000)}m`;
}
function trim(v: number): string {
  const s = Math.abs(v) >= 100 ? v.toFixed(0) : v.toFixed(1);
  return s.replace(/\.0$/, '');
}

/** Full number with separators, for tables and copy text. */
export const formatFull = (n: number | null | undefined): string => (n === null || n === undefined || !Number.isFinite(n) ? 'no data' : group(n));

/** A share between 0 and 1 as "42%". Under 1% shows "<1%". */
export function formatShare(share: number | null | undefined): string {
  if (share === null || share === undefined || !Number.isFinite(share)) return 'no data';
  if (share > 0 && share < 0.01) return '<1%';
  return `${Math.round(share * 100)}%`;
}

/** A ratio such as sessions per learner: one decimal. */
export const formatRatio = (v: number | null | undefined): string => (v === null || v === undefined || !Number.isFinite(v) ? 'no data' : v.toFixed(1));

/** Amounts arrive in cents. Always shows the sign in words-friendly form: "$12.50" or "-$5.00". */
export function formatMoney(cents: number | null | undefined): string {
  if (cents === null || cents === undefined || !Number.isFinite(cents)) return 'no data';
  const abs = Math.abs(cents) / 100;
  const text = abs.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `${cents < 0 ? '-' : ''}$${text}`;
}

/** "Mar 3" from an ISO date or time, in UTC so the same day shows everywhere. */
export function formatDay(iso: string): string {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return iso;
  return new Date(t).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
}

/** "Mar 3 to Mar 9". */
export const formatRange = (from: string, to: string): string => `${formatDay(from)} to ${formatDay(to)}`;

/** Fewer than this many in a group and the number is too small to lean on. */
export const SMALL_SAMPLE = 30;

export interface Share { label: string; value: number }

/** Largest first; the "other" bucket always last; shares are of the whole. Zero total gives zero shares. */
export function withShares(items: readonly Share[], otherLabel = 'other'): Array<Share & { share: number }> {
  const total = items.reduce((sum, item) => sum + Math.max(0, item.value), 0);
  const isOther = (s: Share) => s.label.trim().toLowerCase() === otherLabel;
  const sorted = [...items].sort((a, b) => Number(isOther(a)) - Number(isOther(b)) || b.value - a.value);
  return sorted.map((item) => ({ ...item, share: total > 0 ? Math.max(0, item.value) / total : 0 }));
}

export interface ReadingInput {
  /** What is being counted, plural, lowercase: "visits", "learners", "sign-ups". */
  noun: string;
  current: number;
  previous: number | null | undefined;
  days: Period;
  /** Biggest contributor, if the data has one: "the med-surg unit pages". */
  driver?: string | null;
  /** False for a single measure such as a rate ("Return rate is up"); default true ("Visits are up"). */
  plural?: boolean;
}

/** One sentence for a number: "Visits are up 18% on last week, mostly from the med-surg unit pages." */
export function readingOf(input: ReadingInput): string {
  const { noun, current, previous, days, driver, plural = true } = input;
  const be = plural ? 'are' : 'is';
  const Noun = noun.charAt(0).toUpperCase() + noun.slice(1);
  if (!Number.isFinite(current)) return `No ${noun} data for this period yet.`;
  const trend = trendOf(current, previous);
  const since = periodPhrase(days);
  const from = driver ? `, mostly from ${driver}` : '';
  switch (trend.direction) {
    case 'unknown':
      return `${Noun}: ${formatFull(current)} in the ${periodLabel(days)}. There is no earlier period to compare yet${from}.`;
    case 'new':
      return `${Noun} ${be} new this period: ${formatFull(current)}, and none in ${since}${from}.`;
    case 'flat':
      return `${Noun} ${be} about the same as ${since}${from}.`;
    case 'up':
      return `${Noun} ${be} up ${trend.percent}% on ${since}${from}.`;
    case 'down':
      return `${Noun} ${be} down ${trend.percent}% on ${since}${from}.`;
  }
}

export type Note = { kind: 'range' | 'small' | 'estimated' | 'info'; text: string };

/** Data-quality notes shown under a number. */
export function qualityNotes(opts: { from?: string; to?: string; sample?: number | null; estimated?: boolean; extra?: readonly string[] }): Note[] {
  const notes: Note[] = [];
  if (opts.from && opts.to) notes.push({ kind: 'range', text: `Counted ${formatRange(opts.from, opts.to)}.` });
  if (typeof opts.sample === 'number' && opts.sample < SMALL_SAMPLE) {
    notes.push({ kind: 'small', text: `Small sample (${formatFull(opts.sample)}): treat this as a rough guide.` });
  }
  if (opts.estimated) notes.push({ kind: 'estimated', text: 'Estimated, not an exact count.' });
  for (const text of opts.extra ?? []) notes.push({ kind: 'info', text });
  return notes;
}

/** The text version of a series, for the table under each chart and for screen readers. */
export function describeSeries(points: ReadonlyArray<{ date: string; value: number }>, noun: string): string {
  if (points.length === 0) return `No ${noun} recorded for this period.`;
  const values = points.map((p) => p.value);
  const max = Math.max(...values);
  const peak = points[values.indexOf(max)];
  return `${formatFull(points.reduce((s, p) => s + p.value, 0))} ${noun} over ${points.length} days; the busiest day was ${formatDay(peak.date)} with ${formatFull(max)}.`;
}
