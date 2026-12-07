/**
 * Turns the database's answers (contract.ts) into what each screen shows: one focal number, small supporting numbers,
 * each with its trend, a plain-language reading and quality notes, plus tables for groups. Pure functions (no React, no
 * fetching), unit tested. Counts and groups only: nothing here can carry a person's details.
 */
import type {
  Bucket, BucketList, DataQuality, Metric, MoneyMonthRow, SeriesPoint, SponsorKit, StatsAudience, StatsEngagement, StatsMessages,
  StatsOverview, StatsTraffic,
} from './contract';
import { OTHER_BUCKET_KEY } from './contract';
import {
  fromContractTrend, formatCount, formatDay, formatFull, formatMoney, formatPercent, formatRange, formatRatio, readingOf, trendOf,
  SMALL_SAMPLE, type Days, type Note, type Trend,
} from './interpret';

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

/** Which day windows each screen's database function accepts (docs/crm/CONTRACT.md). Messages and Money have no window. */
export function daysFor(screen: ScreenId): readonly Days[] {
  switch (screen) {
    case 'overview': case 'sponsor-kit': return [30, 90];
    case 'messages': case 'money': return [];
    default: return [7, 30, 90];
  }
}
/** The window to ask a screen for: the chosen one if it accepts it, else the nearest it does. */
export function daysToAsk(screen: ScreenId, chosen: Days): Days | null {
  const ok = daysFor(screen);
  if (ok.length === 0) return null;
  return ok.includes(chosen) ? chosen : ok[0]!;
}

export interface Point { date: string; value: number }
export const toPoints = (series: readonly SeriesPoint[] | undefined): Point[] => (series ?? []).map((p) => ({ date: p.day, value: p.value }));

export interface StatView {
  id: string;
  label: string;
  /** Formatted for the big number. "too few to show" when withheld. */
  value: string;
  /** What the number means, in a sentence a sponsor would follow (the database's own words). */
  meaning: string;
  trend: Trend;
  /** The one-sentence plain reading. */
  reading: string;
  notes: Note[];
  /** True when the value was withheld (fewer than the floor) or is not collected yet. */
  withheld: boolean;
  /** Daily points for a small trend line, when the screen's database answer carries them. */
  spark?: Point[];
  /** In and out bars (money this month): `fraction` is the share of the larger amount. */
  bars?: Array<{ label: string; value: string; fraction: number; tone: 'in' | 'out' }>;
}

export interface TableRow { label: string; value: string; share: string; fraction: number; other: boolean; /** Extra number columns (money by month); when set they replace value and share on screen. */ cells?: string[] }
export interface TableView { id: string; title: string; caption: string; rows: TableRow[]; empty: string; valueHeading: string; labelHeading?: string; /** Headings for `cells`. */ columns?: string[] }

export interface ScreenView {
  id: ScreenId;
  title: string;
  intro: string;
  focal: StatView;
  supporting: StatView[];
  series: { id: string; label: string; noun: string; points: Point[] } | null;
  tables: TableView[];
  /** Data-quality and "not captured yet" notes for the whole screen. */
  notes: Note[];
}

// ---- numbers ---------------------------------------------------------------------------------------------------

export function formatMetric(m: Metric): string {
  if (m.suppressed) return 'too few to show';
  if (m.value === null || m.value === undefined) return 'not collected yet';
  switch (m.unit) {
    case 'percent': return formatPercent(m.value);
    case 'per_week': return `${formatRatio(m.value)} a week`;
    case 'per_day': return `${formatCount(m.value)} a day`;
    case 'ratio': return formatRatio(m.value);
    default: return formatCount(m.value);
  }
}

export function statOf(m: Metric, days: number, opts: { noun?: string; driver?: string | null } = {}): StatView {
  const withheld = m.suppressed || m.value === null || m.value === undefined;
  const trend = withheld ? fromContractTrend(null) : fromContractTrend(m.trend);
  const noun = (opts.noun ?? m.label).toLowerCase();
  const notes: Note[] = [];
  if (m.suppressed) notes.push({ kind: 'small', text: 'Fewer than 10 learners stand behind this, so it is hidden to protect their privacy.' });
  else if (m.value === null || m.value === undefined) notes.push({ kind: 'info', text: 'No data yet. This is not the same as zero.' });
  if (m.estimated) notes.push({ kind: 'estimated', text: 'Estimated, not an exact count.' });
  let reading: string;
  if (m.suppressed) reading = `${m.label} is hidden until at least 10 learners stand behind it.`;
  else if (withheld) reading = `${m.label} has not been collected yet.`;
  else if (!m.trend) reading = `${m.label} is ${formatMetric(m)} in the last ${days} days. There is no earlier period to compare yet.`;
  else reading = readingOf({ noun, shown: formatMetric(m), trend, comparedTo: m.trend.compared_to, days, driver: opts.driver });
  return { id: m.key, label: m.label, value: formatMetric(m), meaning: m.meaning, trend, reading, notes, withheld };
}

// ---- tables ----------------------------------------------------------------------------------------------------

const COUNTS_HEADING: Record<BucketList['counts'], string> = { visits: 'visits', page_views: 'page views', learners: 'learners' };

export function tableOf(id: string, title: string, list: BucketList | undefined, empty = 'Nothing to show for this period yet.'): TableView {
  const buckets: Bucket[] = list?.buckets ?? [];
  const top = buckets.reduce((m, b) => Math.max(m, b.value), 0);
  const folded = list?.folded ?? 0;
  const counts = list ? COUNTS_HEADING[list.counts] : 'count';
  return {
    id, title, empty, valueHeading: counts,
    caption: `By ${counts}.${folded > 0 ? ` ${folded} small ${folded === 1 ? 'group is' : 'groups are'} added into "Other" (fewer than 10).` : ''}`,
    rows: buckets.map((b) => ({
      label: b.key === OTHER_BUCKET_KEY ? 'Other' : b.label,
      value: formatFull(b.value),
      share: formatPercent(b.share),
      fraction: top > 0 ? b.value / top : 0,
      other: b.key === OTHER_BUCKET_KEY,
    })),
  };
}

/** Small tables from plain counts (messages) with no folding. */
export function countsTable(id: string, title: string, caption: string, rows: ReadonlyArray<{ key: string; count: number }> | undefined, empty: string): TableView {
  const list = rows ?? [];
  const total = list.reduce((s, r) => s + r.count, 0);
  const top = list.reduce((m, r) => Math.max(m, r.count), 0);
  return {
    id, title, caption, empty, valueHeading: 'count',
    rows: list.map((r) => ({ label: r.key, value: formatFull(r.count), share: total > 0 ? formatPercent((r.count / total) * 100) : '0%', fraction: top > 0 ? r.count / top : 0, other: false })),
  };
}

// ---- data quality ----------------------------------------------------------------------------------------------

/** What to tell the owner about how far to trust a whole screen: the dates, thin data, estimates and warnings. */
export function qualityOf(q: DataQuality | undefined, period: { days: number; from: string; to: string } | undefined): Note[] {
  const notes: Note[] = [];
  if (period) notes.push({ kind: 'range', text: `Counted ${formatRange(period.from, period.to)} (${period.days} days).` });
  if (!q) return notes;
  if (period && q.days_with_traffic_data === 0) {
    notes.push({ kind: 'info', text: 'No visit data has been pulled in this window, so zero visits means "not pulled yet", not "nobody came".' });
  } else if (period && q.days_with_traffic_data < period.days) {
    notes.push({ kind: 'info', text: `Visit data covers ${q.days_with_traffic_data} of ${period.days} days, so totals may look lower than they were.` });
  }
  if (q.learners_in_window === null) {
    notes.push({ kind: 'small', text: 'Fewer than 10 learners stand behind the study numbers, so they are withheld.' });
  } else if (q.learners_in_window > 0 && q.learners_in_window < SMALL_SAMPLE) {
    notes.push({ kind: 'small', text: `Study numbers rest on ${formatFull(q.learners_in_window)} learners: a small sample, a rough guide only.` });
  } else if (q.learners_in_window === 0) {
    notes.push({ kind: 'info', text: 'No learners in this window yet, so study numbers are empty.' });
  }
  for (const text of q.estimated ?? []) notes.push({ kind: 'estimated', text });
  for (const text of q.warnings ?? []) notes.push({ kind: 'info', text });
  return notes;
}

const notCaptured = (items: readonly string[] | undefined): Note[] => (items ?? []).map((text) => ({ kind: 'info' as const, text: `Not captured yet: ${text}` }));

// ---- screens ---------------------------------------------------------------------------------------------------

const pick = (list: readonly Metric[], key: string): Metric | undefined => list.find((m) => m.key === key);

export function overviewView(d: StatsOverview): ScreenView {
  const days = d.period.days;
  const focalMetric = pick(d.headline, 'visits') ?? d.headline[0];
  const rest = d.headline.filter((m) => m !== focalMetric);
  const money = d.money_this_month[0];
  const sparkFor: Record<string, SeriesPoint[] | undefined> = { pageviews: d.series.pageviews, launch_new: d.series.launch_signups };
  const supporting = rest.map((m) => {
    const sv = statOf(m, days);
    const pts = toPoints(sparkFor[m.key]);
    return pts.length > 1 && !sv.withheld ? { ...sv, spark: pts } : sv;
  });
  if (money) {
    const top = Math.max(1, money.in, money.out);
    supporting.push({
      id: 'money-month', label: `Money this month (${money.currency})`, value: formatMoney(money.net, money.currency),
      meaning: `In ${formatMoney(money.in, money.currency)}, out ${formatMoney(money.out, money.currency)}.`,
      trend: fromContractTrend(null), reading: `Net this month is ${formatMoney(money.net, money.currency)}: in ${formatMoney(money.in, money.currency)}, out ${formatMoney(money.out, money.currency)}.`,
      notes: [], withheld: false,
      bars: [
        { label: 'In', value: formatMoney(money.in, money.currency), fraction: money.in / top, tone: 'in' },
        { label: 'Out', value: formatMoney(money.out, money.currency), fraction: money.out / top, tone: 'out' },
      ],
    });
  }
  return {
    id: 'overview', title: 'Overview', intro: `How Cueory did in the last ${days} days.`,
    focal: statOf(focalMetric!, days),
    supporting,
    series: { id: 'visits', label: 'Visits per day', noun: 'visits', points: toPoints(d.series.visits) },
    tables: [],
    notes: qualityOf(d.data_quality, d.period),
  };
}

export function audienceView(d: StatsAudience): ScreenView {
  const days = d.period.days;
  const a = d.accounts, l = d.launch_list, w = d.learners;
  return {
    id: 'audience', title: 'Audience', intro: 'Who is here. Groups only, never individuals.',
    focal: statOf(l.total, days),
    supporting: [
      statOf(l.new_in_period, days), statOf(l.growth_rate, days),
      statOf(a.total, days), statOf(a.new_in_period, days),
      statOf(w.weekly_active, days), statOf(w.monthly_active, days), statOf(w.new_learners, days), statOf(w.returning_learners, days),
    ],
    series: { id: 'launch-total', label: 'Launch list size', noun: 'subscribers', points: toPoints(l.series_total) },
    tables: [tableOf('campaigns', 'Campaign links', d.campaigns, 'No campaign-link visits yet.')],
    notes: qualityOf(d.data_quality, d.period),
  };
}

export function engagementView(d: StatsEngagement): ScreenView {
  const days = d.period.days;
  const patternTable = (id: string, title: string, rows: ReadonlyArray<{ label: string; share: number }> | undefined): TableView => {
    const top = (rows ?? []).reduce((m, r) => Math.max(m, r.share), 0);
    return {
      id, title, empty: 'Hidden until at least 10 learners stand behind it.', valueHeading: 'share',
      caption: `Share of study activity, ${d.tz} time.`,
      rows: (rows ?? []).map((r) => ({ label: r.label, value: formatPercent(r.share), share: '', fraction: top > 0 ? r.share / top : 0, other: false })),
    };
  };
  return {
    id: 'engagement', title: 'Engagement', intro: 'Whether learners stay and come back.',
    focal: statOf(d.engaged_learners, days),
    supporting: [
      statOf(d.active_learners, days), statOf(d.habit_learners, days), statOf(d.return_rate, days),
      statOf(d.sessions_per_learner_per_week, days), statOf(d.active_days_per_learner_per_week, days),
      statOf(d.lessons_completed, days), statOf(d.answers_checked, days), statOf(d.correct_rate, days),
    ],
    series: null,
    tables: [
      tableOf('modules', 'Course modules', d.content_areas.modules, 'No study activity yet.'),
      tableOf('topics', 'Question topics', d.content_areas.topics, 'No study activity yet.'),
      patternTable('weekdays', 'Busiest days', d.patterns?.by_weekday),
      patternTable('times', 'Busiest times', d.patterns?.by_time_block),
    ],
    notes: [...qualityOf(d.data_quality, d.period), ...notCaptured(d.not_captured)],
  };
}

export function trafficView(d: StatsTraffic): ScreenView {
  const days = d.period.days;
  return {
    id: 'traffic', title: 'Traffic', intro: 'How many people open the site, and from where.',
    focal: statOf(d.visits, days),
    supporting: [statOf(d.pageviews, days), statOf(d.pages_per_visit, days)],
    series: { id: 'visits', label: 'Visits per day', noun: 'visits', points: toPoints(d.series.visits) },
    tables: [
      tableOf('pages', 'Top pages', d.top_pages), tableOf('referrers', 'Where visits come from', d.referrers),
      tableOf('countries', 'Countries', d.countries), tableOf('devices', 'Devices', d.devices),
      tableOf('browsers', 'Browsers', d.browsers), tableOf('os', 'Operating systems', d.operating_systems),
    ],
    notes: qualityOf(d.data_quality, d.period),
  };
}

const count = (id: string, label: string, n: number, meaning: string, reading: string): StatView => ({
  id, label, value: formatFull(n), meaning, reading, notes: [], withheld: false, trend: fromContractTrend(null),
});

export function messagesView(d: StatsMessages): ScreenView {
  const f = d.flags;
  const age = f.oldest_open_age_days;
  return {
    id: 'messages', title: 'Messages', intro: 'What learners are telling you.',
    focal: count('flags-open', 'Reports waiting', f.open, 'Flags from learners that nobody has handled yet.',
      f.open === 0 ? 'Nothing is waiting. Every report has been handled.' : `${formatFull(f.open)} ${f.open === 1 ? 'report is' : 'reports are'} waiting for you${age !== null && age !== undefined ? `; the oldest has waited ${formatFull(age)} ${age === 1 ? 'day' : 'days'}` : ''}.`),
    supporting: [
      count('flags-handled', 'Reports handled', f.handled, 'Flags you have marked handled.', `${formatFull(f.handled)} handled so far.`),
      statOf(f.opened_last_7_days, 7),
      count('inbox-new', 'New messages', d.inbox.by_status.find((r) => r.key === 'new')?.count ?? 0, 'Emails and notes you have not read yet.',
        `${formatFull(d.inbox.by_status.find((r) => r.key === 'new')?.count ?? 0)} unread.`),
    ],
    series: null,
    tables: [
      countsTable('reasons', 'What they report', 'Reports by the reason a student picked.', f.by_reason, 'No reports yet.'),
      countsTable('pages', 'Pages with open reports', 'The pages with the most reports waiting.', f.open_by_page, 'No open reports.'),
      countsTable('sources', 'Where messages come from', 'Messages by where they arrived.', d.inbox.by_source, 'No messages yet.'),
    ],
    notes: [],
  };
}

/** Money by month for one currency (never mixed). Newest month first from the database; the focal number is the newest. */
export function moneyView(rows: readonly MoneyMonthRow[]): ScreenView & { otherCurrencies: string[] } {
  const sorted = [...rows].sort((a, b) => (a.month < b.month ? 1 : -1));
  const currency = sorted.some((r) => r.currency === 'USD') ? 'USD' : (sorted[0]?.currency ?? 'USD');
  const mine = sorted.filter((r) => r.currency === currency);
  const otherCurrencies = [...new Set(sorted.filter((r) => r.currency !== currency).map((r) => r.currency))];
  const now = mine[0], before = mine[1];
  const monthName = (m: string) => new Date(`${m}T00:00:00Z`).toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  const fmt = (c: number) => formatMoney(c, currency);
  const line = (id: string, label: string, cur: number | undefined, prev: number | undefined, meaning: string): StatView => {
    if (cur === undefined) return { id, label, value: 'no data', meaning, reading: `No ${label.toLowerCase()} recorded yet.`, notes: [], withheld: true, trend: fromContractTrend(null) };
    const trend = prev === undefined ? fromContractTrend(null) : trendOf(cur, prev);
    const reading = prev === undefined
      ? `${label} is ${fmt(cur)} in ${monthName(now!.month)}. There is no earlier month to compare yet.`
      : readingOf({ noun: label.toLowerCase(), shown: fmt(cur), trend, comparedTo: `month before (${fmt(prev)})`, days: 30 });
    return { id, label, value: fmt(cur), meaning, reading, notes: [], withheld: false, trend };
  };
  return {
    id: 'money', title: 'Money', intro: `Money in and out for ${now ? monthName(now.month) : 'this month'}. Signs and words, never colour alone.`,
    focal: line('net', 'Net', now?.net, before?.net, 'Money in minus money out.'),
    supporting: [
      line('in', 'In', now?.money_in, before?.money_in, 'Gifts and sponsorships received.'),
      line('out', 'Out', now?.money_out, before?.money_out, 'What running the site cost.'),
    ],
    series: null,
    tables: [{
      id: 'months', title: 'By month', caption: `All amounts in ${currency}. Net is in minus out.`, empty: 'No money recorded yet.', valueHeading: 'in, out and net', labelHeading: 'month',
      columns: ['in', 'out', 'net'],
      rows: mine.map((r) => ({ label: monthName(r.month), value: `${fmt(r.money_in)} in, ${fmt(r.money_out)} out, net ${fmt(r.net)}`, share: '', fraction: 0, other: false, cells: [fmt(r.money_in), fmt(r.money_out), fmt(r.net)] })),
    }],
    notes: otherCurrencies.length ? [{ kind: 'info', text: `Other currencies are not added in: ${otherCurrencies.join(', ')}.` }] : [],
    otherCurrencies,
  };
}

// ---- Sponsor kit -----------------------------------------------------------------------------------------------

export interface KitRow { id: string; label: string; value: string; meaning: string; trendWords: string; arrow: string; withheld: boolean; estimated: boolean }
export interface KitView {
  title: string;
  days: number;
  range: string;
  rows: KitRow[];
  tables: TableView[];
  inventory: Array<{ key: string; label: string; perDay: string; total: string }>;
  gameLine: KitRow | null;
  definitions: SponsorKit['definitions'];
  notes: Note[];
  privacy: string;
}

const kitRow = (m: Metric, label = m.label): KitRow => {
  const s = statOf(m, 30);
  return { id: m.key, label, value: s.value, meaning: m.meaning, trendWords: s.trend.words, arrow: s.trend.arrow, withheld: s.withheld, estimated: m.estimated };
};

export function kitView(d: SponsorKit): KitView {
  const a = d.audience, t = d.traffic, l = d.learners;
  const uniques = t.unique_visitors;
  const rows: KitRow[] = [
    kitRow(a.accounts_total, 'Student accounts'),
    kitRow(a.accounts_growth_rate, 'Account growth'),
    kitRow(a.launch_list_total, 'Email list'),
    kitRow(a.launch_list_growth_rate, 'Email list growth'),
    kitRow(t.visits, 'Visits'),
    kitRow(t.page_views, 'Page views'),
    { id: 'unique_visitors', label: 'Unique visitors', value: 'not available', meaning: uniques.reason, trendWords: 'no comparison yet', arrow: '·', withheld: true, estimated: false },
    kitRow(l.active_learners, 'Active learners'),
    kitRow(l.engaged_learners, 'Engaged learners'),
    kitRow(l.sessions_per_learner_per_week, 'Sessions per learner'),
    kitRow(l.return_rate, 'Return rate'),
  ];
  return {
    title: 'Cueory media kit',
    days: d.period.days,
    range: formatRange(d.period.from, d.period.to),
    rows,
    tables: [
      tableOf('kit-sections', 'Top content areas', d.content_areas.site_sections),
      tableOf('kit-modules', 'Study areas', d.content_areas.study_modules, 'Study areas appear once learners have accounts.'),
      tableOf('kit-geo', 'Geography', d.geography),
      tableOf('kit-devices', 'Devices', d.devices),
    ],
    inventory: d.inventory.groups.map((g) => ({ key: g.key, label: g.label, perDay: formatCount(g.page_views_per_day), total: formatCount(g.page_views) })),
    gameLine: d.inventory.game_page_views_per_day ? kitRow(d.inventory.game_page_views_per_day, 'Game page views') : null,
    definitions: d.definitions,
    notes: [...qualityOf(d.data_quality, d.period), { kind: 'info', text: d.privacy.method }, ...notCaptured(d.not_captured)],
    privacy: d.privacy.method,
  };
}

const list = (items: readonly string[]): string => (items.length <= 1 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`);

/**
 * A short pitch paragraph built only from figures that are on the kit: a figure that is withheld or unavailable is
 * left out, never guessed. Sample data is stamped so it can never pass as real.
 */
export function pitchText(kit: KitView, sample: boolean): string {
  const row = (id: string) => { const r = kit.rows.find((x) => x.id === id); return r && !r.withheld ? r : null; };
  const parts: string[] = ['Cueory is a free study site for nursing students.'];
  const accounts = row('accounts_total'), growth = row('accounts_growth_rate'), launch = row('launch_list_total');
  const visits = row('visits'), views = row('page_views');
  const engaged = row('engaged_learners'), active = row('active_learners'), sessions = row('sessions'), ret = row('return_rate');
  if (accounts) parts.push(`${accounts.value} students have an account${growth && growth.trendWords !== 'no comparison yet' ? ` (account growth ${growth.value} over the last ${kit.days} days)` : ''}.`);
  if (visits) parts.push(`In the last ${kit.days} days (${kit.range}) the site had ${visits.value} visits${views ? ` and ${views.value} page views` : ''}, ${visits.trendWords === 'no change' ? 'about the same as' : visits.trendWords.startsWith('new') ? 'new compared with' : `${visits.trendWords} on`} the period before.`);
  if (active || engaged) parts.push(`${[active && `${active.value} learners were active`, engaged && `${engaged.value} studied on more than one day`].filter(Boolean).join(', ')}${sessions ? `, each averaging ${sessions.value.replace(' a week', '')} sessions a week` : ''}${ret ? `, and ${ret.value} came back` : ''}.`);
  const device = kit.tables.find((t) => t.id === 'kit-devices')?.rows.find((r) => !r.other);
  if (device) parts.push(`${device.share} of visits are on ${device.label.toLowerCase()}.`);
  const areas = kit.tables.find((t) => t.id === 'kit-sections')?.rows.filter((r) => !r.other).slice(0, 3).map((r) => r.label) ?? [];
  if (areas.length) parts.push(`The most-visited areas are ${list(areas)}.`);
  if (launch) parts.push(`The email list has ${launch.value} subscribers.`);
  if (kit.inventory.length) parts.push(`Space for sponsors: ${list(kit.inventory.map((i) => `${i.label.toLowerCase()} (${i.perDay} page views a day)`))}.`);
  const text = parts.join(' ');
  return sample ? `SAMPLE, NOT REAL NUMBERS. ${text}` : text;
}
