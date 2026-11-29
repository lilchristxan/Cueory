import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/**
 * The paper grain behind the marketing pages is written into tokens.css as a data: address, not fetched from
 * /textures/. Firefox cancelled the file's request when a page restyled during load (NS_BINDING_ABORTED, reported
 * as a failed request by the console sweep); an inline image has no request to cancel. The files in public/textures
 * stay the source (tokens.test.ts reads their colors), so this keeps the inline copies equal to them.
 */
const css = readFileSync(new URL('../../src/styles/tokens.css', import.meta.url), 'utf8');
const file = (name: string) => readFileSync(new URL(`../../public/textures/${name}`, import.meta.url), 'utf8').trim();
const inlined = [...css.matchAll(/--silk-grain:\s*url\("data:image\/svg\+xml,([^"]+)"\)/g)].map((m) => decodeURIComponent(m[1]!));
const quotes = (svg: string) => svg.replaceAll('"', "'");

describe('--silk-grain', () => {
  it('is never a fetched address', () => {
    expect(css).not.toMatch(/--silk-grain:\s*url\("(?!data:)/);
  });

  it('has the three inline copies: Daytime, and Evening for the device and for the footer pick', () => {
    expect(inlined).toEqual([quotes(file('grain-day.svg')), quotes(file('grain-evening.svg')), quotes(file('grain-evening.svg'))]);
  });
});
