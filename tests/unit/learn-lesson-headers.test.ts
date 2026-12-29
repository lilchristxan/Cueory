import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

describe('lesson hub header alignment (/learn/[lesson])', () => {
  it('centers the lesson header, modes sub-heading, and reader heading', () => {
    const source = readFileSync(resolve('src/pages/learn/[lesson]/index.astro'), 'utf8');
    expect(source).toContain('<header class="mx-auto max-w-prose text-center">');
    expect(source).toMatch(/class="mx-auto max-w-prose text-center"[^>]*>\s*<h2 id="study-modes-heading"/);
    expect(source).toMatch(/<h2 id="lesson-reader-heading"[^>]*text-center/);
  });
});
