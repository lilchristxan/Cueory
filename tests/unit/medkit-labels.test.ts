import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { barcodeBars, eachContains, EM, fieldSpoken, fitText, labelFields, labelSpoken, markText, splitMarks, textWidth, VIAL_BY_BAND, vialPicture, wrapText } from '../../src/lib/medkit/labels';
import type { DrugLabelData, LabelBand, LabelMark } from '../../src/lib/medkit/types';

const base: DrugLabelData = {
  id: 'l1', generic: 'samplamide', form: 'Injection', strength: '5,000 units/mL', route: 'For subcutaneous use',
  contents: '1 mL single-dose vial', ndc: '0000-1234-56', lot: 'A1234', exp: '01/2080', marks: ['rx-only', 'single-dose'],
  band: 'blue', maker: 'Made-up Labs, Nowhere', container: 'vial', amount: { value: 5000, unit: 'units' }, per: { value: 1, unit: 'mL' },
};

describe('eachContains', () => {
  it('builds the side-panel sentence', () => {
    expect(eachContains(base)).toBe('Each mL contains samplamide 5,000 units.');
    expect(eachContains({ ...base, amount: { value: 25, unit: 'mg' }, per: { value: 1, unit: 'tablet' } })).toBe('Each tablet contains samplamide 25 mg.');
    expect(eachContains({ ...base, amount: { value: 250, unit: 'mg' }, per: { value: 5, unit: 'mL' } })).toBe('Each 5 mL contains samplamide 250 mg.');
    expect(eachContains({ ...base, amount: { value: 0.125, unit: 'mg' } })).toBe('Each mL contains samplamide 0.125 mg.');
  });
});

describe('marks', () => {
  it('prints every mark, boxing extended-release and high alert', () => {
    const all: LabelMark[] = ['rx-only', 'extended-release', 'do-not-crush', 'single-dose', 'multi-dose', 'high-alert', 'refrigerate'];
    for (const m of all) expect(markText(m).text.length).toBeGreaterThan(0);
    expect(markText('extended-release')).toEqual({ text: 'EXTENDED-RELEASE', boxed: true });
    expect(markText('high-alert')).toEqual({ text: 'HIGH ALERT', boxed: true });
    expect(markText('single-dose').text).toBe('Single-dose vial. Discard unused portion.');
    expect(splitMarks(all)).toEqual({ boxed: ['EXTENDED-RELEASE', 'HIGH ALERT'], lines: ['Do not crush or split.', 'Single-dose vial. Discard unused portion.', 'Multiple-dose vial', 'Refrigerate'] });
  });
});

describe('fitText', () => {
  const longest = ['Extended-Release Tablets', '10,000 units/mL', 'abcdefghijklmnopqrstuv'];
  it('keeps the longest sample strings inside their box', () => {
    for (const s of longest) {
      for (const [w, max] of [[432, 64], [272, 54], [200, 36], [120, 22]] as const) {
        const f = fitText(s, w, max, 8, EM.cond);
        if (!f.squeeze) expect(textWidth(s, f.size, EM.cond)).toBeLessThanOrEqual(w);
        expect(f.size).toBeLessThanOrEqual(max);
        expect(f.size).toBeGreaterThanOrEqual(8);
      }
    }
  });
  it('uses the full size for short text and squeezes only when the minimum overflows', () => {
    expect(fitText('demozine', 432, 64, 8, EM.cond)).toEqual({ size: 64, squeeze: false });
    expect(fitText('abcdefghijklmnopqrstuv', 40, 20, 8).squeeze).toBe(true);
  });
});

describe('wrapText', () => {
  it('wraps on spaces within the limit', () => {
    const lines = wrapText('Store at a made-up temperature. Protect from light.', 20);
    expect(lines.every((l) => l.length <= 20)).toBe(true);
    expect(lines.join(' ')).toBe('Store at a made-up temperature. Protect from light.');
  });
});

describe('barcodeBars', () => {
  it('is deterministic and changes with the digits', () => {
    const a = barcodeBars('0000-1234-56');
    expect(barcodeBars('0000-1234-56')).toEqual(a);
    expect(barcodeBars('0000-1234-57')).not.toEqual(a);
    expect(a.modules).toBe(3 + 10 * 7 + 5 + 3);
    for (const b of a.bars) {
      expect(b.w).toBeGreaterThan(0);
      expect(b.x + b.w).toBeLessThanOrEqual(a.modules);
    }
  });
});

describe('vial pictures', () => {
  it('gives every band its own existing carousel vial', () => {
    const bands: LabelBand[] = ['blue', 'green', 'purple', 'red', 'orange', 'teal', 'grey'];
    const names = bands.map((b) => VIAL_BY_BAND[b]);
    expect(new Set(names).size).toBe(bands.length);
    for (const b of bands) expect(existsSync(`public${vialPicture(b)}`)).toBe(true);
  });
});

describe('spoken text', () => {
  it('lists the five pickable parts and reads them', () => {
    const l = { ...base, strength: '250 mg/5 mL', strengthNote: '(50 mg/mL)' };
    expect(labelFields(l).map((f) => f.field)).toEqual(['drug', 'strength', 'form', 'route', 'exp']);
    expect(fieldSpoken({ ...base, strength: '250 mg/5 mL' }, 'strength')).toBe('Strength: 250 mg/5 mL');
    expect(fieldSpoken(l, 'exp')).toBe('Expiration date: 01/2080');
    expect(labelSpoken(base)).toBe('samplamide Injection, 5,000 units per mL, 1 mL single-dose vial, expires 01/2080');
  });
});
