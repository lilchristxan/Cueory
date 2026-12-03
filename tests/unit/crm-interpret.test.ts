import { describe, expect, it } from 'vitest';
import {
  describeSeries, formatCount, formatDay, formatMoney, formatRange, formatRatio, formatShare, qualityNotes, readingOf, trendOf, withShares,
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
  it('writes one plain sentence with the driver', () => {
    expect(readingOf({ noun: 'visits', current: 118, previous: 100, days: 7, driver: 'the med-surg unit pages' }))
      .toBe('Visits are up 18% on last week, mostly from the med-surg unit pages.');
  });
  it('agrees with a singular measure', () => {
    expect(readingOf({ noun: 'return rate', current: 0.4, previous: 0.5, days: 30, plural: false })).toBe('Return rate is down 20% on the 30 days before.');
  });
  it('covers flat, new and unknown', () => {
    expect(readingOf({ noun: 'visits', current: 10, previous: 10, days: 90 })).toBe('Visits are about the same as the 90 days before.');
    expect(readingOf({ noun: 'visits', current: 10, previous: 0, days: 30 })).toMatch(/new this period: 10/);
    expect(readingOf({ noun: 'visits', current: 10, previous: null, days: 30 })).toMatch(/no earlier period to compare yet/);
    expect(readingOf({ noun: 'visits', current: Number.NaN, previous: 1, days: 30 })).toBe('No visits data for this period yet.');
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
    expect(formatDay('2026-11-30')).toBe('Nov 30');
    expect(formatRange('2026-11-01', '2026-11-30')).toBe('Nov 1 to Nov 30');
    expect(formatDay('nonsense')).toBe('nonsense');
  });
});

describe('withShares', () => {
  it('sorts largest first, keeps "other" last and shares add to the whole', () => {
    const rows = withShares([{ label: 'other', value: 50 }, { label: 'a', value: 10 }, { label: 'b', value: 40 }]);
    expect(rows.map((r) => r.label)).toEqual(['b', 'a', 'other']);
    expect(rows.reduce((s, r) => s + r.share, 0)).toBeCloseTo(1);
  });
  it('gives zero shares for an empty total', () => {
    expect(withShares([{ label: 'a', value: 0 }])[0].share).toBe(0);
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
