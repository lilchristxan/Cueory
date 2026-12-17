import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { indexablePages } from '../../src/config/routes';

const source = readFileSync(new URL('../../src/pages/about.astro', import.meta.url), 'utf8');
const markup = source.slice(source.indexOf('<Layout'));

describe('about page shell', () => {
  it('keeps one h1 and the reference design sections in order', () => {
    const headings = [...markup.matchAll(/<h([12])\b[^>]*>([\s\S]*?)<\/h\1>/g)].map((match) => ({
      level: Number(match[1]),
      text: match[2]!.trim(),
    }));

    expect(headings).toEqual([
      {
        level: 1,
        text: 'we know nursing school is<br class="hidden sm:inline" /> hard.',
      },
      { level: 2, text: 'about the founder' },
      { level: 2, text: 'our mission' },
      { level: 2, text: 'help keep cueory accessible.' },
      { level: 2, text: 'more pages' },
    ]);

    const sectionIds = [...markup.matchAll(/<section\b[^>]*aria-labelledby="([^"]+)"/g)].map((match) => match[1]);
    expect(sectionIds).toEqual(['founder-heading', 'mission-heading', 'support-heading', 'pages-heading']);
    for (const id of sectionIds) {
      expect(markup).toContain(`id="${id}"`);
    }
    expect(markup).toMatch(/id="founder-heading"[^>]*text-center/);
    expect(markup).toMatch(/id="pages-heading"[^>]*text-center/);
  });

  it('shows the approved founder statement with no placeholder marker', () => {
    expect(markup).not.toContain('data-placeholder');
    expect(markup).not.toContain('CHRISTIAN-TEXT');
    const paragraphs = [...markup.matchAll(/<p\b([^>]*)>([\s\S]*?)<\/p>/g)];
    expect(paragraphs).toHaveLength(9);

    const founder = markup.match(/<section\b[^>]*aria-labelledby="founder-heading"[^>]*>([\s\S]*?)<\/section>/)?.[1] ?? '';
    const statement = [...founder.matchAll(/<p\b[^>]*>([\s\S]*?)<\/p>/g)].map((match) => match[1]!);
    expect(statement).toHaveLength(8);
    expect(statement[0]).toContain("Hi, my name is Christian, I'm a Christian (Catholic), and I try my best to do Christian things!");
    expect(statement[6]).toContain("We'll keep finding ways to make nursing school simpler. If you'd like to help, you can <a");
    expect(statement[6]).toMatch(/<\/a>, or <a\b[^>]*>write to us<\/a> about how we can work together and do better\.\s*$/);
    expect(statement[7]).toContain('<span class="block">Respectfully,</span><span class="block">Christian</span>');
    expect(founder).toContain('class="max-w-prose"');

    const links = [...statement[6]!.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/g)];
    expect(links).toHaveLength(2);
    expect(links[0]![1]).toContain('href={site.tipPageUrl}');
    expect(links[0]![1]).toContain('target="_blank"');
    expect(links[0]![1]).toContain('rel="noopener noreferrer"');
    expect(links[0]![2]).toBe('support our mission on Ko-fi<span class="sr-only"> (opens in a new tab)</span>');
    expect(links[1]![1]).toContain('href="/message"');
    expect(links[1]![2]).toBe('write to us');

    expect(markup).toContain('To make studying for nursing school simpler, and to give nursing students the materials they need to succeed and become great nurses at an affordable price.');
    // Christian removed the "how we make our lessons" panel (1 Dec 2026).
    expect(markup).not.toContain('how we make our lessons');
    // Christian removed the "what's coming" panel too (1 Dec 2026).
    expect(markup).not.toContain("what's coming");
  });

  it('sets the headline in Ivory over the lagoon on wider screens and keeps it for screen readers on phones', () => {
    const h1 = markup.match(/<h1 class="([^"]+)"/)?.[1] ?? '';
    expect(h1.split(' ')).toEqual(expect.arrayContaining(['about-lagoon-heading', 'sr-only', 'sm:not-sr-only', 'text-display-lg']));
    const tokens = readFileSync(new URL('../../src/styles/tokens.css', import.meta.url), 'utf8');
    expect(tokens).toMatch(/--about-lagoon-on: #f9f5ef;/);
  });

  it('uses the existing brand UI and may be indexed (Christian turned the page on, 30 November 2026)', () => {
    expect(markup.slice(0, markup.indexOf('>'))).not.toContain('noindex');
    expect(indexablePages).toContain('/about');
    expect(markup.match(/class="[^"]*\bveil\b/g)).toHaveLength(4);
    expect(markup).toContain('class="display');
    expect(markup).toContain('href={site.tipPageUrl}');
    expect(markup).toContain('class="copper-button');
    // One bundled script (the lagoon film); nothing inline that the content security policy would block.
    expect(markup.toLowerCase().split('<script').length - 1).toBe(1);
    expect(markup).toContain('<script>\n  import');
    expect(markup).toContain("import { startLagoon } from '../scripts/lagoon';");
    expect(markup).not.toMatch(/<style\b|\sstyle=|is:inline/i);
  });
});
