/**
 * Plain-language reading of CRM numbers. Pure functions only (no React, no fetching) so every sentence is unit tested.
 * Counts only; nothing here ever sees a person.
 */

export type Days = 7 | 30 | 90;
export const DAY_CHOICES: readonly Days[] = Object.freeze([7, 30, 90] as const);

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

export const periodLabel = (days: number): string => `last ${days} days`;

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

/** Amounts arrive in whole cents. "$12.50" or "-$5.00"; another currency shows its code ("EUR 12.50"), never mixed with dollars. */
export function formatMoney(cents: number | null | undefined, currency = 'USD'): string {
  if (cents === null || cents === undefined || !Number.isFinite(cents)) return 'no data';
  const text = (Math.abs(cents) / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const sign = cents < 0 ? '-' : '';
  return currency === 'USD' ? `${sign}$${text}` : `${sign}${currency} ${text}`;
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

export interface ReadingInput {
  /** What is being counted, lowercase: "visits", "learners", "return rate". */
  noun: string;
  /** The formatted number, used only where there is nothing to compare ("Visits: 1,200 in the last 30 days"). */
  shown: string;
  trend: Trend;
  /** Plain words for the comparison window, from the database: "previous 30 days". */
  comparedTo: string;
  days: number;
  /** Biggest contributor, if the data has one: "the med-surg unit pages". */
  driver?: string | null;
}

/** One sentence for a number: "Visits: up 18% on the previous 30 days, mostly from the med-surg unit pages." */
export function readingOf(input: ReadingInput): string {
  const { noun, shown, trend, comparedTo, days, driver } = input;
  const Noun = noun.charAt(0).toUpperCase() + noun.slice(1);
  const from = driver ? `, mostly from ${driver}` : '';
  const against = `the ${comparedTo}`;
  switch (trend.direction) {
    case 'unknown': return `${Noun}: ${shown} in the last ${days} days. There is no earlier period to compare yet${from}.`;
    case 'new': return `${Noun}: new this period, none in ${against}${from}.`;
    case 'flat': return `${Noun}: about the same as ${against}${from}.`;
    case 'up': return `${Noun}: up ${trend.percent}% on ${against}${from}.`;
    case 'down': return `${Noun}: down ${trend.percent}% on ${against}${from}.`;
  }
}

/** The database's own trend (contract.ts) in the words and arrows the screens use. Same rule: under 5 percent is flat. */
export function fromContractTrend(t: { direction: 'up' | 'down' | 'flat'; pct: number | null } | null | undefined): Trend {
  if (!t) return { direction: 'unknown', percent: null, arrow: '·', words: 'no comparison yet' };
  if (t.direction === 'flat') return { direction: 'flat', percent: 0, arrow: '→', words: 'no change' };
  if (t.pct === null) return { direction: 'new', percent: null, arrow: '↑', words: 'new this period' };
  const percent = Math.round(Math.abs(t.pct) * 10) / 10;
  const shown = Number.isInteger(percent) ? String(percent) : percent.toFixed(1);
  return t.direction === 'up'
    ? { direction: 'up', percent, arrow: '↑', words: `up ${shown}%` }
    : { direction: 'down', percent, arrow: '↓', words: `down ${shown}%` };
}

/** A percent already on a 0 to 100 scale ("71.4" becomes "71%"; under 10 keeps a decimal). */
export function formatPercent(p: number | null | undefined): string {
  if (p === null || p === undefined || !Number.isFinite(p)) return 'no data';
  if (p > 0 && p < 1) return '<1%';
  return `${p < 10 ? p.toFixed(1).replace(/\.0$/, '') : Math.round(p)}%`;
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
