/**
 * PROVISIONAL types and made-up sample numbers for the CRM screens, kept in this one file until the data contract
 * (task-crm/data-contract: docs/crm/CONTRACT.md, contract.ts, sample.ts) lands. Swapping means replacing this file's
 * imports; nothing else in the screens names these shapes except `view.ts`, which adapts them.
 * Every number here is invented for layout checks. It is labeled SAMPLE wherever it is shown.
 */
import type { Period } from './interpret';

export interface Point { date: string; value: number }
export interface Measure {
  current: number;
  /** The same measure over the period before; null when there was no earlier period. */
  previous: number | null;
  series?: Point[];
  /** How many people or events stand behind it, for the small-sample note. */
  sampleSize?: number | null;
  estimated?: boolean;
  /** Biggest contributor in words, e.g. "the med-surg unit pages". */
  driver?: string | null;
}
export interface Slice { label: string; value: number }
export interface InventoryItem { label: string; available: number; unit: string; note: string }

export interface CrmData {
  /** True when every number is made up. */
  sample: boolean;
  period: Period;
  from: string;
  to: string;
  audience: { accounts: Measure; newAccounts: Measure; learners: Measure; emailList: Measure; geography: Slice[]; devices: Slice[] };
  engagement: { engaged: Measure; sessionsPerLearner: Measure; returnRate: Measure; topAreas: Slice[] };
  traffic: { visits: Measure; uniques: Measure; topPages: Slice[]; sources: Slice[] };
  messages: { flagsOpen: number; flagsHandled: number; byReason: Slice[] };
  money: { in: Measure; out: Measure; net: Measure };
  inventory: InventoryItem[];
}

const DAY = 86_400_000;
const iso = (t: number) => new Date(t).toISOString().slice(0, 10);

function series(days: number, end: number, base: number, wave: number, lift: number): Point[] {
  return Array.from({ length: days }, (_, i) => ({
    date: iso(end - (days - 1 - i) * DAY),
    value: Math.max(0, Math.round(base + wave * Math.sin(i * 0.9) + lift * i)),
  }));
}
const total = (p: Point[]) => p.reduce((s, x) => s + x.value, 0);

/** Fixed end date so the sample never changes between builds. */
export function provisionalSample(days: Period): CrmData {
  const end = Date.UTC(2026, 10, 30);
  const visits = series(days, end, 120, 30, 0.8);
  const uniques = visits.map((p) => ({ date: p.date, value: Math.round(p.value * 0.62) }));
  const scale = days / 30;
  return {
    sample: true,
    period: days,
    from: iso(end - (days - 1) * DAY),
    to: iso(end),
    audience: {
      accounts: { current: 412, previous: 355, sampleSize: 412 },
      newAccounts: { current: Math.round(57 * scale), previous: Math.round(44 * scale), sampleSize: Math.round(57 * scale) },
      learners: { current: Math.round(288 * Math.min(1, 0.5 + scale / 2)), previous: Math.round(240 * Math.min(1, 0.5 + scale / 2)) },
      emailList: { current: 1280, previous: 1122, sampleSize: 1280 },
      geography: [
        { label: 'Arizona', value: 96 }, { label: 'California', value: 71 }, { label: 'Texas', value: 58 },
        { label: 'Florida', value: 44 }, { label: 'Guam and Northern Marianas', value: 12 }, { label: 'other', value: 131 },
      ],
      devices: [{ label: 'phone', value: 301 }, { label: 'computer', value: 96 }, { label: 'tablet', value: 15 }],
    },
    engagement: {
      engaged: { current: 174, previous: 150, driver: 'the med-surg unit pages' },
      sessionsPerLearner: { current: 4.6, previous: 4.1 },
      returnRate: { current: 0.43, previous: 0.47 },
      topAreas: [
        { label: 'Fundamentals', value: 910 }, { label: 'Med-surg I', value: 780 }, { label: 'Study skills', value: 340 },
        { label: 'Daily puzzle', value: 295 }, { label: 'other', value: 120 },
      ],
    },
    traffic: {
      visits: { current: total(visits), previous: Math.round(total(visits) * 0.85), series: visits, driver: 'the med-surg unit pages' },
      uniques: { current: total(uniques), previous: Math.round(total(uniques) * 0.9), series: uniques },
      topPages: [
        { label: '/learn/med-surg', value: 1480 }, { label: '/learn/fundamentals', value: 1210 }, { label: '/play', value: 860 },
        { label: '/', value: 640 }, { label: 'other', value: 410 },
      ],
      sources: [
        { label: 'direct', value: 1900 }, { label: 'search', value: 1100 }, { label: 'instagram', value: 620 },
        { label: 'other', value: 280 },
      ],
    },
    messages: {
      flagsOpen: 3, flagsHandled: 11,
      byReason: [{ label: 'typo', value: 5 }, { label: 'confusing', value: 4 }, { label: 'broken', value: 3 }, { label: 'other', value: 2 }],
    },
    money: {
      in: { current: 4200, previous: 3000 },
      out: { current: 1500, previous: 1500 },
      net: { current: 2700, previous: 1500 },
    },
    inventory: [
      { label: 'Study-break sponsor line', available: 4, unit: 'slots a month', note: 'one plain line under the daily puzzle; no pop-ups' },
      { label: 'Lesson-unit sponsorship', available: 2, unit: 'units', note: 'a thank-you line at the end of one unit' },
      { label: 'Email list mention', available: 2, unit: 'sends a month', note: 'one sentence in the launch-update email' },
    ],
  };
}
