import { describe, expect, it } from 'vitest';
import { plot } from '../../src/islands/crm/Charts';
import { provisionalSample } from '../../src/islands/crm/provisional';
import { SCREENS, audienceView, engagementView, kitView, messagesView, moneyView, overviewView, pitchText, screenFor, trafficView } from '../../src/islands/crm/view';

const data = provisionalSample(30);

describe('screens', () => {
  it('every screen has one focal number with a trend and a reading', () => {
    for (const s of SCREENS) {
      if (s.id === 'sponsor-kit') { expect(screenFor(s.id, data)).toBeNull(); continue; }
      const v = screenFor(s.id, data)!;
      expect(v.focal.value).not.toBe('');
      expect(v.focal.reading.length).toBeGreaterThan(10);
      expect(v.focal.trend.words).not.toBe('');
    }
  });
  it('builds the focal numbers from the data', () => {
    expect(trafficView(data).focal.label).toBe('Visits');
    expect(audienceView(data).focal.value).toBe('412');
    expect(engagementView(data).supporting.map((s) => s.label)).toEqual(['Sessions per learner', 'Return rate']);
    expect(moneyView(data).focal.value).toBe('$27.00');
    expect(overviewView(data).supporting).toHaveLength(4);
  });
  it('geography keeps the "other" bucket last', () => {
    const rows = audienceView(data).tables.find((t) => t.id === 'geography')!.rows;
    expect(rows[rows.length - 1].label).toBe('other');
  });
  it('messages shows counts, not a fake trend', () => {
    const v = messagesView(data);
    expect(v.focal.trend.words).toBe('a count, not a trend');
    expect(v.focal.reading).toBe('3 reports are waiting for you.');
    expect(messagesView({ ...data, messages: { ...data.messages, flagsOpen: 0 } }).focal.reading).toMatch(/Nothing is waiting/);
    expect(messagesView({ ...data, messages: { ...data.messages, flagsOpen: 1 } }).focal.reading).toBe('1 report is waiting for you.');
  });
  it('empty groups give an empty table, not a crash', () => {
    const empty = { ...data, traffic: { ...data.traffic, topPages: [] } };
    expect(trafficView(empty).tables[0].rows).toEqual([]);
  });
});

describe('sponsor kit', () => {
  const kit = kitView(data);
  it('lays out every figure a sponsor asks for', () => {
    expect(kit.rows.map((r) => r.id)).toEqual(['audience', 'growth', 'visits', 'uniques', 'engaged', 'sessions', 'return', 'email-list']);
    expect(kit.tables.map((t) => t.id)).toEqual(['kit-areas', 'kit-geo', 'kit-devices']);
    expect(kit.inventory.length).toBeGreaterThan(0);
  });
  it('pitch text uses only numbers that are on the kit, and stamps sample data', () => {
    const text = pitchText(kit, data);
    expect(text.startsWith('SAMPLE, NOT REAL NUMBERS.')).toBe(true);
    for (const r of kit.rows) expect(text).toContain(r.value);
    expect(text).toContain('Fundamentals');
    expect(text).toContain('1,280');
    // every number in the pitch appears on the kit
    const shown = new Set([...kit.rows.flatMap((r) => [r.value, r.trendWords]), ...kit.tables.flatMap((t) => t.rows.map((r) => r.share)), ...kit.inventory.map((i) => String(i.available))]);
    for (const n of text.replace(/SAMPLE, NOT REAL NUMBERS\./, '').match(/\d[\d,.]*%?/g) ?? []) {
      const ok = [...shown].some((s) => s.includes(n)) || kit.range.includes(n) || /^(30|7|90)$/.test(n);
      expect(ok, n).toBe(true);
    }
  });
  it('real data is not stamped', () => {
    const real = { ...data, sample: false };
    expect(pitchText(kitView(real), real)).not.toMatch(/SAMPLE/);
  });
  it('leaves out clauses it has no number for', () => {
    const none = { ...data, sample: false, inventory: [], engagement: { ...data.engagement, topAreas: [] } };
    const text = pitchText(kitView(none), none);
    expect(text).not.toMatch(/most-used areas|Open to sponsors/);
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
