import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { site } from '../../src/config/site';

const source = readFileSync(new URL('../../src/pages/support.astro', import.meta.url), 'utf8');
const markup = source;
const anchorTags = [...markup.matchAll(/<a\b[\s\S]*?<\/a>/g)].map(([tag]) => tag);
const articles = [...markup.matchAll(/<article\b[\s\S]*?<\/article>/g)].map(([tag]) => tag);

describe('support page: four ways to help (approved rendering, 2026-11-30)', () => {
  it('has four cards in the rendering order, each with its own glove picture', () => {
    expect(articles).toHaveLength(4);
    const files = ['glove-green', 'glove-blue', 'glove-periwinkle', 'glove-pink'];
    const labels = ['give', 'partner', 'share', 'improve'];
    articles.forEach((card, index) => {
      expect(card).toContain(`gloves.${files[index]!.replace('glove-', '')}.file`);
      expect(card).toContain(`<p class="support-label">${labels[index]}</p>`);
    });
    expect(source).toContain("alt: 'green glove friend in a surgical cap, hugging a syringe'");
    expect(source).toContain("alt: 'blue glove friend in a bright bandana, hugging a blood tube and a pen'");
    expect(source).toContain("alt: 'periwinkle glove friend with heart cheeks, hugging a roll of gauze'");
    expect(source).toContain("alt: 'pink glove friend in a white cap, holding a pen'");
  });

  it('gives every glove picture its size, lazy loading and async decoding', () => {
    const images = [...markup.matchAll(/<img\b[\s\S]*?\/>/g)].map(([tag]) => tag);
    expect(images).toHaveLength(4);
    for (const image of images) {
      expect(image).toMatch(/width=\{gloves\.\w+\.width\}/);
      expect(image).toContain('height="1000"');
      expect(image).toContain('loading="lazy"');
      expect(image).toContain('decoding="async"');
      expect(image).toMatch(/alt=\{gloves\.\w+\.alt\}/);
    }
  });

  it('keeps the rendering\'s words', () => {
    for (const words of [
      'four ways to help',
      'supporting our mission',
      'making nursing school simpler for more nursing students.',
      'support on Ko-fi',
      'one-time or monthly, for new lessons and keeping the site up.',
      'advertise with us',
      'reach nursing students where they study: a lesson, a daily game or the newsletter.',
      'tell a classmate',
      'send cueory to your study group. it helps more than you think.',
      'send us an idea',
      'spot a mistake or want a feature? we read every message.',
      'write to us',
      'share cueory',
      'our mission',
      'to make studying for nursing school simpler, and to give nursing students the materials they need to succeed and become great nurses at an affordable price.',
      'thank you for helping nursing students.',
    ]) {
      expect(markup).toContain(words);
    }
    expect(markup).not.toMatch(/\b(?:dollars|donate now|subscribe now|guaranteed)\b/i);
  });

  it('uses site.ts for the outside link, the address and the share address', () => {
    expect(source).toContain("import { site } from '../config/site'");
    expect(markup).toContain('href={site.tipPageUrl}');
    expect(markup).toContain('mailto:${site.contactEmail}?subject=advertising%20with%20cueory');
    expect(markup).toContain('aria-label="email us about advertising"');
    expect(markup).toContain('id="advertise"');
    expect(markup).toContain('data-share-url={site.url}');
    expect(markup).not.toMatch(/\bhref\s*=\s*["']https?:\/\//i);
    expect(anchorTags).toHaveLength(3);
    expect(anchorTags[1]).toContain('>email us<');
    expect(markup).not.toContain('href="/advertise"');
    expect(anchorTags[2]).toContain('href="/message"');
  });

  it('accepts an HTTPS tip URL or the documented empty setting, never an unsafe destination', () => {
    const tipUrl: string = String(site.tipPageUrl);
    if (tipUrl === '') {
      expect(markup).toContain('the support link is not available yet.');
    } else {
      const url = new URL(tipUrl);
      expect(url.protocol).toBe('https:');
      expect(url.username).toBe('');
      expect(url.password).toBe('');
    }
    expect(markup).toMatch(/site\.tipPageUrl\s*\?\s*\(/);
    expect(markup).toContain('the support link is not available yet.');
  });

  it('protects the outside link against reverse tabnabbing and says it opens a new tab', () => {
    const kofi = anchorTags[0]!;
    expect(kofi).toContain('target="_blank"');
    expect(kofi).toMatch(/\brel="noopener noreferrer"/);
    expect(kofi).not.toContain('data-new-tab-cue');
    expect(kofi).toContain('<span class="sr-only"> (opens in a new tab)</span>');
  });

  it('marks the Ko-fi link with the home page\'s own cup-and-heart drawing, never another company\'s logo file', () => {
    // Christian, 30 November 2026: use the mark the home page already has. It is our own line drawing (HomeHero.astro).
    const hero = readFileSync(new URL('../../src/components/HomeHero.astro', import.meta.url), 'utf8');
    for (const path of ['M3 5h18v9a7 7 0 0 1-7 7h-4a7 7 0 0 1-7-7Zm18 2h3a4 4 0 0 1 0 8h-3', 'm12 16-4-4c-2-3 2-5 4-2 2-3 6-1 4 2Z']) {
      expect(hero).toContain(path);
      expect(markup).toContain(path);
    }
    expect(markup).toContain('data-testid="support-kofi-mark"');
    expect(markup).not.toMatch(/<img[^>]*ko-?fi/i);
    expect(markup).not.toMatch(/Ko-fi logo/);
  });

  it('makes the share control a real button with a polite status, and uses no inline script or style', () => {
    expect(markup).toMatch(/<button\s+type="button"\s+data-share-button/);
    expect(markup).toMatch(/role="status"\s+aria-live="polite"/);
    expect(markup).not.toMatch(/\sstyle=/);
    expect(source).toContain("import { initSupportShare } from '../scripts/supportshare'");
    expect(source.toLowerCase().split('<script').length - 1).toBe(1);
  });
});
