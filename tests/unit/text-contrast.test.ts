import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const tokens = readFileSync(new URL('../../src/styles/tokens.css', import.meta.url), 'utf8');
const css = readFileSync(new URL('../../src/styles/math-board.css', import.meta.url), 'utf8');

const lum = (hex: string) => {
  const v = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * v[0]! + 0.7152 * v[1]! + 0.0722 * v[2]!;
};
const ratio = (a: string, b: string) => { const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x); return (hi! + 0.05) / (lo! + 0.05); };
/** Every definition of a token: the first is the light palette, the later ones override it in the Evening palette. */
const defs = (name: string) => Array.from(tokens.matchAll(new RegExp(`${name}:\\s*(#[0-9a-fA-F]{6})`, 'g')), (m) => m[1]!);

describe('text highlight contrast (every text colour on every highlight, light and Evening)', () => {
  const colors = ['--mb-ink-0', '--mb-ink-1', '--mb-ink-2', '--mb-tx-3', '--mb-tx-4'];
  const highlights = ['--mb-hl-0', '--mb-hl-1', '--mb-hl-2', '--mb-hl-3'];

  it('a highlighted run keeps the dark highlight foreground whatever its text colour: the rule comes after the colours', () => {
    const rule = css.indexOf('.tx-r[data-h] { color: var(--mb-hl-ink)');
    expect(rule).toBeGreaterThan(-1);
    for (const n of [0, 1, 2, 3, 4]) expect(css.indexOf(`.tx-r[data-c="${n}"]`)).toBeLessThan(rule);
  });

  for (const palette of ['light', 'Evening'] as const) {
    it(`${palette}: the foreground a highlighted run really gets is 4.5:1 or better on every highlight`, () => {
      // The highlight colours and their foreground are one set shared by both palettes (no Evening override).
      expect(defs('--mb-hl-ink')).toHaveLength(1);
      for (const h of highlights) expect(defs(h), h).toHaveLength(1);
      const fg = defs('--mb-hl-ink')[0]!;
      for (const h of highlights) expect(ratio(fg, defs(h)[0]!), `${h} in ${palette}`).toBeGreaterThanOrEqual(4.5);
    });
  }

  it('every text colour pair is listed so a new colour or highlight cannot slip past this test', () => {
    for (const c of colors) expect(tokens, c).toContain(`${c}:`);
    for (const n of [0, 1, 2, 3, 4]) expect(css).toContain(`.tx-r[data-c="${n}"]`);
    expect(css.match(/\.tx-r\[data-h="\d"\]/g)).toHaveLength(highlights.length);
  });
});
