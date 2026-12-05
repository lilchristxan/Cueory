import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { indexablePages } from '../../src/config/routes';
import { site } from '../../src/config/site';

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');
const source = read('../../src/pages/resources.astro');

describe('resources page (held as coming soon)', () => {
  it('uses Layout noindex and stays out of the public sitemap', () => {
    expect(source).toMatch(/<Layout\b[\s\S]*?\bnoindex\b/);
    expect(indexablePages).not.toContain('/resources');
  });

  it('is a plain coming-soon page: no placeholder text, no sample data, one heading', () => {
    expect(source).toContain('resources are coming soon.');
    expect(source).not.toMatch(/data-placeholder|\[[a-z][^\]]*(pending|sample)[^\]]*\]|<select|<form/i);
    expect((source.match(/<h1\b/g) ?? []).length).toBe(1);
  });

  it('asks visitors to support development through the shared support line', () => {
    expect(source).toContain("import SupportLine from '../components/SupportLine.astro'");
    expect(source).toContain('<SupportLine');
    expect(source).not.toMatch(/https?:\/\//i);
  });
});

describe('support line component', () => {
  const line = read('../../src/components/SupportLine.astro');

  it("says we're still building and links 'support' to the configured tip page only", () => {
    expect(line).toContain("we're still building. please");
    expect(line).toContain('our development.');
    expect(line).toContain('href={site.tipPageUrl}');
    expect(line).not.toMatch(/https?:\/\//i);
    expect(site.tipPageUrl).toMatch(/^https:\/\/ko-fi\.com\//);
  });

  it('opens normally in a new tab with noopener and tells screen readers', () => {
    expect(line).toContain('target="_blank"');
    expect(line).toMatch(/rel="noopener noreferrer"/);
    expect(line).toContain('(opens in a new tab)');
  });

  it('is used by every full-page coming-soon screen', () => {
    for (const path of [
      '../../src/components/ComingSoonPanel.astro',
      '../../src/pages/coming-soon.astro',
      '../../src/pages/resources.astro',
      '../../src/pages/play/crossword.astro',
      '../../src/pages/play/stat.astro',
      '../../src/pages/anatomy.astro',
    ]) {
      expect(read(path), path).toContain('<SupportLine');
    }
  });
});
