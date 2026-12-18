import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

const pages = new URL('../../src/pages/', import.meta.url).pathname;

function astroFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return astroFiles(path);
    return path.endsWith('.astro') ? [path] : [];
  });
}

describe('living sky opt-in (D-pending)', () => {
  it('only the home page and the course library ask Layout for the sky', () => {
    const optedIn = astroFiles(pages)
      .filter((file) => /<Layout\b[^>]*\bsky\b/s.test(readFileSync(file, 'utf8')))
      .map((file) => relative(pages, file))
      .sort();
    expect(optedIn).toEqual(['courses.astro', 'index.astro']);
  });

  it('the course library loads the sky ink styles and the theme bridge like home', () => {
    const source = readFileSync(join(pages, 'courses.astro'), 'utf8');
    expect(source).toContain("import '../styles/skyink.css'");
    expect(source).toContain('connectSkyThemePicker(document.documentElement)');
  });

  it('keeps the course cards on solid surface panels', () => {
    const source = readFileSync(join(pages, 'courses.astro'), 'utf8');
    expect(source).toMatch(/data-course-id=\{course\.id\} class="[^"]*\bbg-surface\b/);
    expect(source).not.toMatch(/bg-surface\/|backdrop-blur/);
  });
});
