import { describe, expect, it } from 'vitest';
import { plot } from '../../src/islands/crm/Charts';
import type { Metric } from '../../src/islands/crm/contract';
import { liveSource, looksRight, isRefusal } from '../../src/islands/crm/live';
import { loadScreen } from '../../src/islands/crm/load';
import {
  sampleAudience, sampleEngagement, sampleMessages, sampleMoneyByMonth, sampleOverview, sampleSponsorKit, sampleTraffic,
} from '../../src/islands/crm/sample';
import { sampleSource, type CrmSource } from '../../src/islands/crm/source';
import {
  SCREENS, audienceView, daysFor, daysToAsk, engagementView, formatMetric, kitView, messagesView, moneyView, overviewView, pitchText,
  qualityOf, statOf, tableOf, trafficView,
} from '../../src/islands/crm/view';

const metric = (extra: Partial<Metric> = {}): Metric => ({
  key: 'm', label: 'Visits', value: 1200, unit: 'count', meaning: 'm', trend: { direction: 'up', pct: 18, window_days: 30, compared_to: 'previous 30 days' },
  estimated: false, suppressed: false, source: 'derived', ...extra,
});

describe('statOf', () => {
  it('shows value, trend arrow and words, and a one-sentence reading', () => {
    const s = statOf(metric(), 30, { driver: 'the med-surg unit pages' });
    expect(s.value).toBe('1,200');
    expect(s.trend).toMatchObject({ arrow: '↑', words: 'up 18%' });
    expect(s.reading).toBe('Visits: up 18% on the previous 30 days, mostly from the med-surg unit pages.');
  });
  it('never shows a number for a suppressed metric and says why', () => {
    const s = statOf(metric({ value: null, suppressed: true, trend: null }), 30);
    expect(s.value).toBe('too few to show');
    expect(s.withheld).toBe(true);
    expect(s.notes[0].kind).toBe('small');
    expect(s.reading).toMatch(/hidden until at least 10 learners/);
  });
  it('says "not collected yet" rather than zero when there is no value', () => {
    const s = statOf(metric({ value: null, trend: null }), 30);
    expect(s.value).toBe('not collected yet');
    expect(s.notes[0].text).toMatch(/not the same as zero/);
  });
  it('marks estimates and reads rates in the singular', () => {
    const s = statOf(metric({ label: 'Return rate', unit: 'percent', value: 71.4, estimated: true }), 30);
    expect(s.value).toBe('71%');
    expect(s.reading).toMatch(/^Return rate: up/);
    expect(s.notes.map((n) => n.kind)).toContain('estimated');
  });
  it('formats each unit', () => {
    expect(formatMetric(metric({ unit: 'per_week', value: 2.8 }))).toBe('2.8 a week');
    expect(formatMetric(metric({ unit: 'per_day', value: 40 }))).toBe('40 a day');
    expect(formatMetric(metric({ unit: 'ratio', value: 2.8 }))).toBe('2.8');
  });
  it('a metric with no trend still reads sensibly', () => {
    expect(statOf(metric({ trend: null }), 30).reading).toMatch(/no earlier period to compare/);
  });
});

describe('qualityOf', () => {
  const period = { days: 30, from: '2026-11-03', to: '2026-12-02' };
  const q = { ...sampleOverview.data_quality };
  it('names the date range', () => {
    expect(qualityOf(q, period)[0].text).toBe('Counted Nov 3 to Dec 2 (30 days).');
  });
  it('warns that zero visits can mean not pulled yet, and that coverage is partial', () => {
    expect(qualityOf({ ...q, days_with_traffic_data: 0 }, period).some((n) => /not pulled yet/.test(n.text))).toBe(true);
    expect(qualityOf({ ...q, days_with_traffic_data: 12 }, period).some((n) => /12 of 30 days/.test(n.text))).toBe(true);
  });
  it('says so when the learner count itself is withheld', () => {
    expect(qualityOf({ ...q, learners_in_window: null as unknown as number }, period).some((n) => /Fewer than 10 learners/.test(n.text))).toBe(true);
  });
  it('flags a small learner sample and passes the database warnings through', () => {
    const notes = qualityOf({ ...q, learners_in_window: 12, warnings: ['No Kit data'] }, period);
    expect(notes.some((n) => n.kind === 'small')).toBe(true);
    expect(notes.some((n) => n.text === 'No Kit data')).toBe(true);
  });
});

describe('screens built from the contract samples', () => {
  const views = [overviewView(sampleOverview), audienceView(sampleAudience), engagementView(sampleEngagement), trafficView(sampleTraffic), messagesView(sampleMessages), moneyView(sampleMoneyByMonth)];
  it('every screen has one focal number with a trend word and a reading', () => {
    for (const v of views) {
      expect(v.focal.value).not.toBe('');
      expect(v.focal.reading.length).toBeGreaterThan(10);
      expect(v.focal.trend.words).not.toBe('');
    }
    expect(SCREENS).toHaveLength(7);
  });
  it('overview leads with visits and carries the money line', () => {
    const v = overviewView(sampleOverview);
    expect(v.focal.label).toBe('Visits');
    expect(v.supporting.some((s) => s.id === 'money-month' && s.value === '$20.00')).toBe(true);
    expect(v.series?.points).toHaveLength(30);
  });
  it('tables keep the Other bucket and say how many small groups were folded', () => {
    const t = tableOf('x', 'Pages', sampleTraffic.top_pages);
    expect(t.rows[t.rows.length - 1]).toMatchObject({ label: 'Other', other: true });
    expect(t.caption).toMatch(/6 small groups are added into "Other" \(fewer than 10\)/);
  });
  it('messages shows the open count, the oldest age and a link target', () => {
    const v = messagesView(sampleMessages);
    expect(v.focal.value).toBe('4');
    expect(v.focal.reading).toBe('4 reports are waiting for you; the oldest has waited 12 days.');
    expect(messagesView({ ...sampleMessages, flags: { ...sampleMessages.flags, open: 0, oldest_open_age_days: null } }).focal.reading).toMatch(/Nothing is waiting/);
  });
  it('engagement shows hidden patterns as an empty table, not a crash', () => {
    const v = engagementView({ ...sampleEngagement, patterns: null });
    expect(v.tables.find((t) => t.id === 'weekdays')!.rows).toEqual([]);
  });
  it('money reads the newest month, never mixes currencies, and handles no rows', () => {
    const v = moneyView([...sampleMoneyByMonth, { month: '2026-10-01', currency: 'USD', money_in: 1000, money_out: 500, net: 500 }, { month: '2026-11-01', currency: 'EUR', money_in: 100, money_out: 0, net: 100 }]);
    expect(v.focal.value).toBe('$20.00');
    expect(v.focal.reading).toMatch(/up 300% on the month before/);
    expect(v.otherCurrencies).toEqual(['EUR']);
    expect(moneyView([]).focal.withheld).toBe(true);
  });
  it('money by month gives in, out and net their own columns, and keeps the joined sentence', () => {
    const t = moneyView(sampleMoneyByMonth).tables[0]!;
    expect(t.columns).toEqual(['in', 'out', 'net']);
    for (const r of t.rows) {
      expect(r.cells).toHaveLength(3);
      expect(r.value).toContain(r.cells![0]!);
    }
    expect(trafficView(sampleTraffic).tables.every((x) => x.columns === undefined && x.rows.every((r) => r.cells === undefined))).toBe(true);
  });
});

describe('periods', () => {
  it('overview and the kit only take 30 or 90; messages and money take none', () => {
    expect(daysFor('overview')).toEqual([30, 90]);
    expect(daysFor('traffic')).toEqual([7, 30, 90]);
    expect(daysFor('messages')).toEqual([]);
    expect(daysToAsk('sponsor-kit', 7)).toBe(30);
    expect(daysToAsk('traffic', 7)).toBe(7);
    expect(daysToAsk('money', 7)).toBeNull();
  });
});

describe('sponsor kit', () => {
  const kit = kitView(sampleSponsorKit);
  it('lays out every figure a sponsor asks for, with unique visitors honestly unavailable', () => {
    expect(kit.rows.map((r) => r.id)).toEqual(['accounts_total', 'accounts_growth_rate', 'launch_list_total', 'launch_list_growth_rate', 'visits', 'page_views', 'unique_visitors', 'active_learners', 'engaged_learners', 'sessions', 'return_rate']);
    expect(kit.rows.find((r) => r.id === 'unique_visitors')).toMatchObject({ value: 'not available', withheld: true });
    expect(kit.tables.map((t) => t.id)).toEqual(['kit-sections', 'kit-modules', 'kit-geo', 'kit-devices']);
    expect(kit.inventory.length).toBeGreaterThan(0);
  });
  it('pitch text uses only numbers that are on the kit, and stamps sample data', () => {
    const text = pitchText(kit, true);
    expect(text.startsWith('SAMPLE, NOT REAL NUMBERS.')).toBe(true);
    for (const id of ['accounts_total', 'visits', 'launch_list_total']) expect(text).toContain(kit.rows.find((r) => r.id === id)!.value);
    const shown = [...kit.rows.flatMap((r) => [r.value, r.trendWords]), ...kit.tables.flatMap((t) => t.rows.map((r) => r.share)), ...kit.inventory.map((i) => i.perDay), kit.range, String(kit.days)].join(' | ');
    for (const n of text.replace('SAMPLE, NOT REAL NUMBERS.', '').match(/\d[\d,.]*/g) ?? []) expect(shown, n).toContain(n.replace(/\.$/, ''));
  });
  it('real data is not stamped, and a withheld figure is left out rather than guessed', () => {
    const hidden = { ...sampleSponsorKit, learners: { ...sampleSponsorKit.learners, engaged_learners: { ...sampleSponsorKit.learners.engaged_learners, value: null, suppressed: true, trend: null } } };
    const text = pitchText(kitView(hidden), false);
    expect(text).not.toMatch(/SAMPLE/);
    expect(text).not.toMatch(/studied on more than one day/);
    expect(text).not.toMatch(/unique/i);
  });
});

describe('plot', () => {
  it('stays inside the box and puts the biggest value highest', () => {
    const xy = plot([{ date: 'a', value: 1 }, { date: 'b', value: 5 }, { date: 'c', value: 3 }]);
    expect(xy[1].y).toBeLessThan(xy[0].y);
    for (const p of xy) { expect(p.x).toBeGreaterThanOrEqual(0); expect(p.x).toBeLessThanOrEqual(360); expect(p.y).toBeGreaterThanOrEqual(0); expect(p.y).toBeLessThanOrEqual(140); }
    expect(plot([])).toEqual([]);
    expect(plot([{ date: 'a', value: 0 }])).toHaveLength(1);
  });
});

describe('loadScreen', () => {
  it('loads every screen from the sample source', async () => {
    for (const s of SCREENS) expect((await loadScreen(sampleSource, s.id, 30)).kind).toBe(s.id === 'sponsor-kit' ? 'kit' : 'screen');
  });
  it('re-labels the sample window to the one asked for', async () => {
    const r = await loadScreen(sampleSource, 'traffic', 7);
    expect(r.kind === 'screen' && r.view.notes[0].text).toMatch(/\(7 days\)/);
  });
  it('maps a refusal and a failure, and never draws half a screen when the shape is wrong', async () => {
    const make = (kind: 'refused' | 'failed' | 'bad'): CrmSource => ({ sample: false, flagsHref: '/x', openFlags: async () => ({ kind: 'failed' }), call: (async () => (kind === 'bad' ? { kind: 'ok', value: {} } : { kind })) as CrmSource['call'] });
    expect((await loadScreen(make('refused'), 'overview', 30)).kind).toBe('refused');
    expect((await loadScreen(make('failed'), 'traffic', 30)).kind).toBe('failed');
    expect((await loadScreen(make('bad'), 'traffic', 30)).kind).toBe('failed');
  });
});

describe('live source helpers', () => {
  it('treats the database refusal and auth failures as refused, other errors as failed', () => {
    expect(isRefusal({ code: '42501' })).toBe(true);
    expect(isRefusal({ code: 'PGRST301' })).toBe(true);
    expect(isRefusal({ status: 403 })).toBe(true);
    expect(isRefusal({ code: '22023' })).toBe(false);
    expect(isRefusal(null)).toBe(false);
  });
  it('checks the rough shape', () => {
    expect(looksRight('crm_money_by_month', [])).toBe(true);
    expect(looksRight('crm_money_by_month', {})).toBe(false);
    expect(looksRight('crm_stats_traffic', {})).toBe(true);
    expect(looksRight('crm_stats_traffic', null)).toBe(false);
    expect(typeof liveSource().call).toBe('function');
  });
});
