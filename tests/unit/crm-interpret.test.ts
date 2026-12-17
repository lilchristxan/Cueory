import { describe, expect, it } from 'vitest';
import {
  describeSeries, formatCount, formatDay, formatMoney, formatPercent, formatRange, formatRatio, formatShare, fromContractTrend, qualityNotes, readingOf, trendOf,
} from '../../src/islands/crm/interpret';

describe('trendOf', () => {
  it('says up and down with whole percents, an arrow and words', () => {
    expect(trendOf(118, 100)).toEqual({ direction: 'up', percent: 18, arrow: '↑', words: 'up 18%' });
    expect(trendOf(96, 100)).toEqual({ direction: 'down', percent: 4, arrow: '↓', words: 'down 4%' });
  });
  it('calls a tiny change no change', () => {
    expect(trendOf(1000, 1001).direction).toBe('flat');
    expect(trendOf(0, 0).words).toBe('no change');
  });
  it('handles an empty earlier period without dividing by zero', () => {
    expect(trendOf(5, 0)).toMatchObject({ direction: 'new', percent: null, words: 'new this period' });
    expect(trendOf(5, null).direction).toBe('unknown');
    expect(trendOf(5, undefined).words).toMatch(/no earlier period/);
    expect(trendOf(Number.NaN, 4).direction).toBe('unknown');
  });
  it('does not call a drop to zero "new"', () => {
    expect(trendOf(0, 40)).toMatchObject({ direction: 'down', percent: 100 });
  });
});

describe('readingOf', () => {
  const base = { noun: 'visits', shown: '1,200', comparedTo: 'previous 30 days', days: 30 };
  it('writes one plain sentence with the driver', () => {
    expect(readingOf({ ...base, trend: trendOf(118, 100), driver: 'the med-surg unit pages' }))
      .toBe('Visits: up 18% on the previous 30 days, mostly from the med-surg unit pages.');
    expect(readingOf({ ...base, noun: 'return rate', trend: trendOf(40, 50) })).toBe('Return rate: down 20% on the previous 30 days.');
  });
  it('covers flat, new and unknown', () => {
    expect(readingOf({ ...base, trend: trendOf(10, 10) })).toBe('Visits: about the same as the previous 30 days.');
    expect(readingOf({ ...base, trend: trendOf(10, 0) })).toBe('Visits: new this period, none in the previous 30 days.');
    expect(readingOf({ ...base, trend: trendOf(10, null) })).toBe('Visits: 1,200 in the last 30 days. There is no earlier period to compare yet.');
  });
});

describe('fromContractTrend', () => {
  it('uses the database direction (5 percent band) and keeps one decimal', () => {
    expect(fromContractTrend({ direction: 'up', pct: 12.5 })).toMatchObject({ direction: 'up', words: 'up 12.5%', arrow: '↑' });
    expect(fromContractTrend({ direction: 'down', pct: -20 })).toMatchObject({ direction: 'down', words: 'down 20%', arrow: '↓' });
    expect(fromContractTrend({ direction: 'flat', pct: 1.2 })).toMatchObject({ direction: 'flat', words: 'no change' });
  });
  it('reads up with no percent as new, and null as no comparison', () => {
    expect(fromContractTrend({ direction: 'up', pct: null }).words).toBe('new this period');
    expect(fromContractTrend(null)).toMatchObject({ direction: 'unknown', words: 'no comparison yet' });
  });
});

describe('formatting', () => {
  it('shortens big counts and keeps small ones whole', () => {
    expect(formatCount(412)).toBe('412');
    expect(formatCount(1280)).toBe('1,280');
    expect(formatCount(12_300)).toBe('12.3k');
    expect(formatCount(120_000)).toBe('120k');
    expect(formatCount(2_500_000)).toBe('2.5m');
    expect(formatCount(null)).toBe('no data');
  });
  it('formats shares, ratios, money and dates', () => {
    expect(formatShare(0.426)).toBe('43%');
    expect(formatShare(0.004)).toBe('<1%');
    expect(formatShare(0)).toBe('0%');
    expect(formatRatio(4.6)).toBe('4.6');
    expect(formatMoney(2700)).toBe('$27.00');
    expect(formatMoney(-500)).toBe('-$5.00');
    expect(formatMoney(1250, 'EUR')).toBe('EUR 12.50');
    expect(formatPercent(71.4)).toBe('71%');
    expect(formatPercent(4.2)).toBe('4.2%');
    expect(formatPercent(0.4)).toBe('<1%');
    expect(formatDay('2026-11-30')).toBe('Nov 30');
    expect(formatRange('2026-11-01', '2026-11-30')).toBe('Nov 1 to Nov 30');
    expect(formatDay('nonsense')).toBe('nonsense');
  });
});

describe('qualityNotes', () => {
  it('names the range, flags small samples and estimates', () => {
    const notes = qualityNotes({ from: '2026-11-01', to: '2026-11-30', sample: 12, estimated: true });
    expect(notes.map((n) => n.kind)).toEqual(['range', 'small', 'estimated']);
    expect(notes[1].text).toMatch(/Small sample \(12\)/);
  });
  it('stays quiet for a big sample', () => {
    expect(qualityNotes({ sample: 500 })).toEqual([]);
  });
});

describe('describeSeries', () => {
  it('names the total and the busiest day, or says nothing was recorded', () => {
    const text = describeSeries([{ date: '2026-11-01', value: 3 }, { date: '2026-11-02', value: 9 }], 'visits');
    expect(text).toBe('12 visits over 2 days; the busiest day was Nov 2 with 9.');
    expect(describeSeries([], 'visits')).toBe('No visits recorded for this period.');
  });
});
