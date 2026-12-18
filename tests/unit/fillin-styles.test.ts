import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

/** The fill-in stylesheet: every box that shows a student's own text wraps a long unbroken run (a web address) instead of overflowing. */
const css = readFileSync(resolve(__dirname, '../..', 'src/styles/fillin.css'), 'utf-8').replace(/\/\*[\s\S]*?\*\//g, '');

/** The declarations of every rule whose selector list names `selector` exactly, outside @media blocks and inside them alike. */
function declarationsFor(selector: string): string[] {
  const found: string[] = [];
  for (const match of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const selectors = match[1]!.split(',').map((each) => each.trim());
    if (selectors.includes(selector)) found.push(match[2]!);
  }
  return found;
}

const wraps = (selector: string) => declarationsFor(selector).some((body) => /overflow-wrap:\s*anywhere/.test(body));

describe('fill-in text wrapping', () => {
  it.each([
    // the builder
    '.fi-text', '.fi-line-input', '.fi-grow::after', '.fi-chip-word', '.fi-popover-word', '.fi-alt',
    // practice and results
    '.fi-practice-line', '.fi-results-text', '.fi-feedback-text',
    // the printed pages
    '.fi-sheet-row > div', '.fi-rule-answer', '.fi-sheet-title', '.fi-sheet-foot > :first-child', '.fi-bank > span',
  ])('%s wraps a long unbroken run anywhere', (selector) => {
    expect(declarationsFor(selector).length, `${selector} has a rule`).toBeGreaterThan(0);
    expect(wraps(selector)).toBe(true);
  });

  it('lets a blank chip and an accepted answer grow taller when their text wraps, and never wider than their row', () => {
    for (const selector of ['.fi-chip', '.fi-alt', '.fi-app[data-phone] .fi-chip']) {
      const bodies = declarationsFor(selector).join(';');
      expect(bodies, selector).not.toMatch(/(^|[;\s])height:/);
    }
    expect(declarationsFor('.fi-chip').join(';')).toMatch(/max-width:\s*100%/);
    expect(declarationsFor('.fi-chip-wrap').join(';')).toMatch(/max-width:\s*100%/);
    expect(declarationsFor('.fi-alt').join(';')).toMatch(/max-width:\s*100%/);
  });
});
