import { describe, expect, it } from 'vitest';
import { CAMPAIGN_DESTINATION, campaignSources, isCampaignSource } from '../../src/config/campaigns';

describe('campaign links', () => {
  it('names each source in lower-case letters, digits and hyphens, once', () => {
    for (const source of campaignSources) expect(source).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
    expect(new Set(campaignSources).size).toBe(campaignSources.length);
    expect(isCampaignSource('tiktok')).toBe(true);
    expect(isCampaignSource('../admin')).toBe(false);
  });

  it('points search engines at the home page, never at an address taken from the link', () => {
    expect(CAMPAIGN_DESTINATION).toBe('/');
  });
});
