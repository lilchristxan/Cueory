/**
 * Turns the CRM's numbers into what each screen shows: one focal number, a few small ones, each with its trend and a
 * plain sentence, plus tables for the groups. Pure functions (no React, no fetching), unit tested.
 * Counts and groups only: nothing here can carry a person's details.
 */
import {
  formatCount, formatFull, formatMoney, formatRange, formatRatio, formatShare, periodLabel, qualityNotes, readingOf, trendOf, withShares,
  type Note, type Period, type Trend,
} from './interpret';
import type { CrmData, InventoryItem, Measure, Point, Slice } from './provisional';

export const SCREENS = Object.freeze([
  { id: 'overview', label: 'Overview' },
  { id: 'audience', label: 'Audience' },
  { id: 'engagement', label: 'Engagement' },
  { id: 'traffic', label: 'Traffic' },
  { id: 'messages', label: 'Messages' },
  { id: 'money', label: 'Money' },
  { id: 'sponsor-kit', label: 'Sponsor kit' },
] as const);
export type ScreenId = typeof SCREENS[number]['id'];
export const isScreenId = (v: unknown): v is ScreenId => SCREENS.some((s) => s.id === v);

export interface StatView {
  id: string;
  label: string;
  /** Formatted for the big number. */
  value: string;
  /** What the number means, in a sentence a sponsor would follow. */
  meaning: string;
  trend: Trend;
  /** The one-sentence plain reading. */
  reading: string;
  notes: Note[];
  series: Point[];
  /** "visits": the noun for the chart's text version. */
  noun: string;
}

export interface TableRow { label: string; value: string; share: string; fraction: number }
export interface TableView { id: string; title: string; caption: string; rows: TableRow[]; empty: string }

export interface ScreenView {
  id: ScreenId;
  title: string;
  intro: string;
  focal: StatView;
  supporting: StatView[];
  tables: TableView[];
}

type Format = (n: number) => string;

interface StatSpec {
  id: string;
  label: string;
  noun: string;
  meaning: string;
  measure: Measure;
  format?: Format;
  /** Singular measure ("Return rate is up"). */
  single?: boolean;
}

export function stat(data: CrmData, spec: StatSpec): StatView {
  const { measure } = spec;
  const format = spec.format ?? formatCount;
  const trend = trendOf(measure.current, measure.previous);
  return {
    id: spec.id,
    label: spec.label,
    value: format(measure.current),
    meaning: spec.meaning,
    trend,
    reading: readingOf({ noun: spec.noun, current: measure.current, previous: measure.previous, days: data.period, driver: measure.driver, plural: !spec.single }),
    notes: qualityNotes({ from: data.from, to: data.to, sample: measure.sampleSize, estimated: measure.estimated }),
    series: measure.series ?? [],
    noun: spec.noun,
  };
}

export function table(id: string, title: string, caption: string, slices: readonly Slice[], empty = 'Nothing to show for this period yet.'): TableView {
  const rows = withShares(slices);
  const top = rows.reduce((m, r) => Math.max(m, r.value), 0);
  return {
    id, title, caption, empty,
    rows: rows.map((r) => ({ label: r.label, value: formatFull(r.value), share: formatShare(r.share), fraction: top > 0 ? r.value / top : 0 })),
  };
}

const learnersMeaning = 'People with an account who studied at least once in the period.';

export function overviewView(d: CrmData): ScreenView {
  return {
    id: 'overview', title: 'Overview', intro: `How Cueory did in the ${periodLabel(d.period)}.`,
    focal: stat(d, { id: 'visits', label: 'Visits', noun: 'visits', meaning: 'Times someone opened the site.', measure: d.traffic.visits }),
    supporting: [
      stat(d, { id: 'learners', label: 'Active learners', noun: 'learners', meaning: learnersMeaning, measure: d.audience.learners }),
      stat(d, { id: 'new-accounts', label: 'New accounts', noun: 'new accounts', meaning: 'Accounts created in the period.', measure: d.audience.newAccounts }),
      stat(d, { id: 'email-list', label: 'Email list', noun: 'subscribers', meaning: 'People who asked for launch updates.', measure: d.audience.emailList }),
      stat(d, { id: 'net', label: 'Net money', noun: 'net income', single: true, meaning: 'Money in minus money out.', measure: d.money.net, format: formatMoney }),
    ],
    tables: [],
  };
}

export function audienceView(d: CrmData): ScreenView {
  const a = d.audience;
  return {
    id: 'audience', title: 'Audience', intro: 'Who is here. Groups only, never individuals.',
    focal: stat(d, { id: 'accounts', label: 'Accounts', noun: 'accounts', meaning: 'Everyone who has made an account.', measure: a.accounts }),
    supporting: [
      stat(d, { id: 'new-accounts', label: 'New accounts', noun: 'new accounts', meaning: 'Accounts created in the period.', measure: a.newAccounts }),
      stat(d, { id: 'learners', label: 'Active learners', noun: 'learners', meaning: learnersMeaning, measure: a.learners }),
      stat(d, { id: 'email-list', label: 'Email list', noun: 'subscribers', meaning: 'People who asked for launch updates.', measure: a.emailList }),
    ],
    tables: [
      table('geography', 'Where they are', 'Accounts by state or region. Small groups are combined as "other".', a.geography),
      table('devices', 'What they use', 'Accounts by device type.', a.devices),
    ],
  };
}

export function engagementView(d: CrmData): ScreenView {
  const e = d.engagement;
  return {
    id: 'engagement', title: 'Engagement', intro: 'Whether learners stay and come back.',
    focal: stat(d, { id: 'engaged', label: 'Engaged learners', noun: 'engaged learners', meaning: 'Learners who studied on more than one day in the period.', measure: e.engaged }),
    supporting: [
      stat(d, { id: 'sessions', label: 'Sessions per learner', noun: 'sessions per learner', single: true, meaning: 'How many times the average learner sat down to study.', measure: e.sessionsPerLearner, format: formatRatio }),
      stat(d, { id: 'return', label: 'Return rate', noun: 'return rate', single: true, meaning: 'Share of learners who came back after their first visit.', measure: e.returnRate, format: formatShare }),
    ],
    tables: [table('areas', 'Top content areas', 'Study sessions by area of the site.', e.topAreas)],
  };
}

export function trafficView(d: CrmData): ScreenView {
  const t = d.traffic;
  return {
    id: 'traffic', title: 'Traffic', intro: 'How many people open the site, and from where.',
    focal: stat(d, { id: 'visits', label: 'Visits', noun: 'visits', meaning: 'Times someone opened the site.', measure: t.visits }),
    supporting: [stat(d, { id: 'uniques', label: 'Unique visitors', noun: 'unique visitors', meaning: 'Different browsers that visited. One person on two devices counts twice.', measure: t.uniques })],
    tables: [
      table('pages', 'Top pages', 'Visits by page.', t.topPages),
      table('sources', 'Where visits come from', 'Visits by how people arrived.', t.sources),
    ],
  };
}

export function messagesView(d: CrmData): ScreenView {
  const m = d.messages;
  const open: Measure = { current: m.flagsOpen, previous: null };
  const handled: Measure = { current: m.flagsHandled, previous: null };
  const base = stat(d, { id: 'flags-open', label: 'Reports waiting', noun: 'reports waiting', meaning: 'Flags from learners that nobody has looked at yet.', measure: open });
  return {
    id: 'messages', title: 'Messages', intro: 'What learners are telling you.',
    focal: { ...base, trend: { direction: 'unknown', percent: null, arrow: '·', words: 'a count, not a trend' }, reading: m.flagsOpen === 0 ? 'Nothing is waiting. Every report has been handled.' : `${formatFull(m.flagsOpen)} ${m.flagsOpen === 1 ? 'report is' : 'reports are'} waiting for you.` },
    supporting: [{ ...stat(d, { id: 'flags-handled', label: 'Reports handled', noun: 'reports handled', meaning: 'Flags you have marked handled.', measure: handled }), trend: { direction: 'unknown', percent: null, arrow: '·', words: 'a count, not a trend' }, reading: `${formatFull(m.flagsHandled)} handled so far.` }],
    tables: [table('reasons', 'What they report', 'Reports by reason, all time.', m.byReason, 'No reports yet.')],
  };
}

export function moneyView(d: CrmData): ScreenView {
  const m = d.money;
  return {
    id: 'money', title: 'Money', intro: 'Money in and out. Signs and words, never colour alone.',
    focal: stat(d, { id: 'net', label: 'Net', noun: 'net income', single: true, meaning: 'Money in minus money out.', measure: m.net, format: formatMoney }),
    supporting: [
      stat(d, { id: 'in', label: 'In', noun: 'money in', single: true, meaning: 'Gifts and sponsorships received.', measure: m.in, format: formatMoney }),
      stat(d, { id: 'out', label: 'Out', noun: 'money out', single: true, meaning: 'What running the site cost.', measure: m.out, format: formatMoney }),
    ],
    tables: [],
  };
}

export function screenFor(id: ScreenId, d: CrmData): ScreenView | null {
  switch (id) {
    case 'overview': return overviewView(d);
    case 'audience': return audienceView(d);
    case 'engagement': return engagementView(d);
    case 'traffic': return trafficView(d);
    case 'messages': return messagesView(d);
    case 'money': return moneyView(d);
    case 'sponsor-kit': return null;
  }
}

// ---- Sponsor kit ----------------------------------------------------------------------------------------------

export interface KitRow { id: string; label: string; value: string; meaning: string; trendWords: string; arrow: string; reading: string }
export interface KitView {
  sample: boolean;
  title: string;
  period: Period;
  range: string;
  rows: KitRow[];
  tables: TableView[];
  inventory: InventoryItem[];
  notes: Note[];
}

const kitRow = (v: StatView, label = v.label): KitRow => ({ id: v.id, label, value: v.value, meaning: v.meaning, trendWords: v.trend.words, arrow: v.trend.arrow, reading: v.reading });

export function kitView(d: CrmData): KitView {
  const a = d.audience, t = d.traffic, e = d.engagement;
  const rows = [
    kitRow(stat(d, { id: 'audience', label: 'Audience size', noun: 'accounts', meaning: 'Students with a free account.', measure: a.accounts })),
    kitRow(stat(d, { id: 'growth', label: 'New accounts', noun: 'new accounts', meaning: 'How fast the audience is growing.', measure: a.newAccounts })),
    kitRow(stat(d, { id: 'visits', label: 'Visits', noun: 'visits', meaning: `Times the site was opened in the ${periodLabel(d.period)}.`, measure: t.visits })),
    kitRow(stat(d, { id: 'uniques', label: 'Unique visitors', noun: 'unique visitors', meaning: 'Different browsers that visited.', measure: t.uniques })),
    kitRow(stat(d, { id: 'engaged', label: 'Engaged learners', noun: 'engaged learners', meaning: 'Learners who studied on more than one day.', measure: e.engaged })),
    kitRow(stat(d, { id: 'sessions', label: 'Sessions per learner', noun: 'sessions per learner', single: true, meaning: 'How often a learner sits down to study.', measure: e.sessionsPerLearner, format: formatRatio })),
    kitRow(stat(d, { id: 'return', label: 'Return rate', noun: 'return rate', single: true, meaning: 'Share of learners who come back.', measure: e.returnRate, format: formatShare })),
    kitRow(stat(d, { id: 'email-list', label: 'Email list', noun: 'subscribers', meaning: 'People who opted in to launch updates.', measure: a.emailList })),
  ];
  return {
    sample: d.sample,
    title: 'Cueory media kit',
    period: d.period,
    range: formatRange(d.from, d.to),
    rows,
    tables: [
      table('kit-areas', 'Top content areas', 'Study sessions by area.', e.topAreas),
      table('kit-geo', 'Geography', 'Accounts by state or region; small groups are combined as "other".', a.geography),
      table('kit-devices', 'Devices', 'Accounts by device type.', a.devices),
    ],
    inventory: d.inventory,
    notes: qualityNotes({ from: d.from, to: d.to, extra: ['Every figure is an aggregate count. No personal data is shared.'] }),
  };
}

const list = (items: readonly string[]): string => (items.length <= 1 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`);

/** A short pitch paragraph built only from the figures in the kit. Sample data is stamped so it can never pass as real. */
export function pitchText(kit: KitView, data: CrmData): string {
  const row = (id: string) => kit.rows.find((r) => r.id === id);
  const parts: string[] = [];
  const visits = row('visits'), uniques = row('uniques'), audience = row('audience'), growth = row('growth');
  const engaged = row('engaged'), sessions = row('sessions'), ret = row('return'), list_ = row('email-list');
  parts.push('Cueory is a free study site for nursing students.');
  if (audience) parts.push(`${audience.value} students have an account${growth ? `, and ${growth.value} joined in the ${periodLabel(kit.period)} (${growth.trendWords} on the period before)` : ''}.`);
  if (visits && uniques) parts.push(`In the ${periodLabel(kit.period)} (${kit.range}) the site had ${visits.value} visits from ${uniques.value} unique visitors, ${visits.trendWords} on the period before.`);
  if (engaged && sessions && ret) parts.push(`${engaged.value} learners studied on more than one day, averaging ${sessions.value} sessions each, and ${ret.value} came back.`);
  const device = withShares(data.audience.devices)[0];
  if (device && device.share > 0) parts.push(`${formatShare(device.share)} of accounts study on a ${device.label}.`);
  const areas = withShares(data.engagement.topAreas).filter((r) => r.label !== 'other').slice(0, 3).map((r) => r.label);
  if (areas.length) parts.push(`The most-used areas are ${list(areas)}.`);
  if (list_) parts.push(`The email list has ${list_.value} subscribers.`);
  if (kit.inventory.length) parts.push(`Open to sponsors: ${list(kit.inventory.map((i) => `${formatFull(i.available)} ${i.unit} (${i.label.toLowerCase()})`))}.`);
  const text = parts.join(' ');
  return kit.sample ? `SAMPLE, NOT REAL NUMBERS. ${text}` : text;
}
