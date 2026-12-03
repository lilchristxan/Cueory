import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { K_ANONYMITY_FLOOR, OTHER_BUCKET_KEY, TREND_FLAT_BAND_PCT } from '../../src/islands/crm/contract';
import { computeTrend, describeTrend, foldSmallBuckets } from '../../src/islands/crm/trend';
import {
  sampleAudience,
  sampleEngagement,
  sampleMessages,
  sampleMoneyByMonth,
  sampleOverview,
  sampleSponsorKit,
  sampleTraffic,
} from '../../src/islands/crm/sample';

const migration = readFileSync(
  new URL('../../supabase/migrations/20261202090000_crm_stats_sponsor_kit.sql', import.meta.url),
  'utf8',
);

describe('computeTrend', () => {
  it('is up, down or flat around the 5 percent band', () => {
    expect(computeTrend(110, 100, 30)).toEqual({ direction: 'up', pct: 10, window_days: 30, compared_to: 'previous 30 days' });
    expect(computeTrend(80, 100, 30)?.direction).toBe('down');
    expect(computeTrend(80, 100, 30)?.pct).toBe(-20);
    expect(computeTrend(103, 100, 30)?.direction).toBe('flat');
    expect(computeTrend(105, 100, 30)?.direction).toBe('up');
    expect(computeTrend(95, 100, 30)?.direction).toBe('down');
  });

  it('handles an earlier window of zero', () => {
    expect(computeTrend(5, 0, 7)).toEqual({ direction: 'up', pct: null, window_days: 7, compared_to: 'previous 7 days' });
    expect(computeTrend(0, 0, 7)).toEqual({ direction: 'flat', pct: 0, window_days: 7, compared_to: 'previous 7 days' });
  });

  it('refuses nonsense', () => {
    expect(computeTrend(-1, 5, 7)).toBeNull();
    expect(computeTrend(1, Number.NaN, 7)).toBeNull();
  });

  it('rounds to one decimal', () => {
    expect(computeTrend(1234, 1000, 30)?.pct).toBe(23.4);
  });

  it('uses the same floor and flat band as the database', () => {
    expect(migration).toMatch(/create function crm\.k_floor\(\)[\s\S]*?select 10 \$\$/);
    expect(migration).toMatch(new RegExp(`abs\\(v_pct\\) < ${TREND_FLAT_BAND_PCT} then 'flat'`));
    expect(K_ANONYMITY_FLOOR).toBe(10);
  });
});

describe('describeTrend', () => {
  it('speaks plainly', () => {
    expect(describeTrend(null)).toBe('no comparison yet');
    expect(describeTrend(computeTrend(110, 100, 30))).toBe('up 10% on the previous 30 days');
    expect(describeTrend(computeTrend(100, 100, 30))).toBe('about the same as the previous 30 days');
    expect(describeTrend(computeTrend(3, 0, 30))).toBe('up from none in the previous 30 days');
  });
});

describe('foldSmallBuckets', () => {
  const rows = [
    { key: 'a', label: 'A', value: 12 },
    { key: 'b', label: 'B', value: 3 },
    { key: 'c', label: 'C', value: 9 },
  ];

  it('folds buckets under the floor into Other, last', () => {
    const out = foldSmallBuckets(rows);
    expect(out.buckets.map((b) => b.key)).toEqual(['a', OTHER_BUCKET_KEY]);
    expect(out.buckets[1]).toMatchObject({ value: 12, share: 50 });
    expect(out.folded).toBe(2);
    expect(out.total).toBe(24);
  });

  it('sorts largest first and leaves an empty list empty', () => {
    expect(foldSmallBuckets([{ key: 'x', label: 'X', value: 10 }, { key: 'y', label: 'Y', value: 20 }]).buckets.map((b) => b.key)).toEqual(['y', 'x']);
    expect(foldSmallBuckets([])).toEqual({ buckets: [], total: 0, folded: 0 });
  });
});

describe('sample answers', () => {
  const lists = [
    sampleAudience.campaigns,
    sampleEngagement.content_areas.modules,
    sampleEngagement.content_areas.topics,
    sampleTraffic.top_pages,
    sampleTraffic.referrers,
    sampleTraffic.countries,
    sampleTraffic.devices,
    sampleSponsorKit.geography,
    sampleSponsorKit.devices,
    sampleSponsorKit.content_areas.site_sections,
  ];

  it('keep every named bucket at or above the floor, with Other last', () => {
    for (const list of lists) {
      const named = list.buckets.filter((b) => b.key !== OTHER_BUCKET_KEY);
      for (const bucket of named) expect(bucket.value).toBeGreaterThanOrEqual(K_ANONYMITY_FLOOR);
      const otherAt = list.buckets.findIndex((b) => b.key === OTHER_BUCKET_KEY);
      if (otherAt !== -1) expect(otherAt).toBe(list.buckets.length - 1);
    }
  });

  it('carry a meaning on every metric and no personal data', () => {
    const text = JSON.stringify([sampleOverview, sampleAudience, sampleEngagement, sampleTraffic, sampleMessages, sampleMoneyByMonth, sampleSponsorKit]);
    expect(text).not.toMatch(/@[a-z0-9-]+\./i);
    expect(text).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/);
    for (const metric of [...sampleOverview.headline, ...Object.values(sampleSponsorKit.learners)]) {
      expect(metric.meaning.length).toBeGreaterThan(10);
    }
  });

  it('give the overview 30 daily points per series', () => {
    for (const points of Object.values(sampleOverview.series)) expect(points).toHaveLength(30);
  });
});
