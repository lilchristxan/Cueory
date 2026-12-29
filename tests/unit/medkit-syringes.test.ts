import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { SYRINGE_IDS, SYRINGE_SPECS } from '../../src/lib/medkit/specs';
import { compare, geometry, layout, magnifierWindow, markCount, nudge, step, ticks, valueAt, xOf } from '../../src/lib/medkit/syringes';
import { Syringe } from '../../src/islands/medkit/Syringe';

const S = SYRINGE_SPECS;

describe('syringe geometry', () => {
  it('orders barrel diameters: 1 mL slim, 10 mL fattest, insulin slim', () => {
    const d = (id: keyof typeof S) => geometry(S[id]).barrelD;
    expect(d('tb-1ml')).toBeLessThan(d('std-3ml'));
    expect(d('std-3ml')).toBeLessThan(d('std-5ml'));
    expect(d('std-5ml')).toBeLessThan(d('std-10ml'));
    for (const id of ['insulin-100u', 'insulin-50u', 'insulin-30u'] as const) expect(d(id)).toBeLessThan(d('std-3ml'));
    expect(geometry(S['tb-1ml']).scaleLen).toBeGreaterThan(geometry(S['std-3ml']).scaleLen);
  });
  it('lays every syringe out inside its own box', () => {
    for (const id of SYRINGE_IDS) {
      const L = layout(S[id]);
      expect(L.x0).toBeGreaterThan(L.barrelX);
      expect(L.xMax).toBeLessThan(L.barrelEnd);
      expect(L.width).toBeGreaterThan(L.barrelEnd);
    }
  });
});

describe('ticks', () => {
  const nums = (id: keyof typeof S) => ticks(S[id]).filter((t) => t.text).map((t) => t.text);
  it('prints the expected numbers', () => {
    expect(nums('tb-1ml')).toEqual(['0.1', '0.2', '0.3', '0.4', '0.5', '0.6', '0.7', '0.8', '0.9', '1.0']);
    expect(nums('std-3ml')).toEqual(['0.5', '1', '1.5', '2', '2.5', '3']);
    expect(nums('std-5ml')).toEqual(['1', '2', '3', '4', '5']);
    expect(nums('std-10ml')).toEqual(['1', '2', '3', '4', '5', '6', '7', '8', '9', '10']);
    expect(nums('insulin-100u')).toEqual(['10', '20', '30', '40', '50', '60', '70', '80', '90', '100']);
    expect(nums('insulin-50u')).toEqual(['5', '10', '15', '20', '25', '30', '35', '40', '45', '50']);
    expect(nums('insulin-30u')).toEqual(['5', '10', '15', '20', '25', '30']);
  });
  it('has one line per graduation with length classes', () => {
    const t = ticks(S['tb-1ml']);
    expect(t).toHaveLength(101);
    expect(t[5].cls).toBe('medium');
    expect(t[10].cls).toBe('numbered');
    expect(t[3].cls).toBe('small');
    expect(t[0].text).toBeUndefined();
    expect(ticks(S['std-10ml'])).toHaveLength(51);
    expect(ticks(S['insulin-100u'])).toHaveLength(51);
    expect(t[30].value).toBe(0.3);
  });
});

describe('xOf and valueAt', () => {
  it('round-trips every mark of every syringe', () => {
    for (const id of SYRINGE_IDS) {
      for (const t of ticks(S[id])) {
        expect(xOf(S[id], t.value)).toBeCloseTo(t.x, 6);
        expect(valueAt(S[id], t.x)).toBe(t.value);
      }
    }
  });
  it('snaps and clamps', () => {
    const s = S['tb-1ml'];
    expect(valueAt(s, xOf(s, 0.453))).toBe(0.45);
    expect(valueAt(s, -100)).toBe(0);
    expect(valueAt(s, 10000)).toBe(1);
  });
});

describe('nudge and step', () => {
  const s = S['tb-1ml'];
  it('moves one mark with arrows and ten with page keys', () => {
    expect(nudge(s, 0.3, 'ArrowUp', false)).toBe(0.31);
    expect(nudge(s, 0.3, 'ArrowLeft', false)).toBe(0.29);
    expect(nudge(s, 0.3, 'PageUp', false)).toBe(0.4);
    expect(nudge(s, 0.3, 'PageDown', false)).toBe(0.2);
    expect(nudge(s, 0.3, 'ArrowRight', true)).toBe(0.4);
    expect(nudge(s, 0.3, 'Home', false)).toBe(0);
    expect(nudge(s, 0.3, 'End', false)).toBe(1);
    expect(nudge(s, 0.3, 'a', false)).toBeNull();
    expect(nudge(s, 0.99, 'PageUp', false)).toBe(1);
    expect(nudge(S['std-5ml'], 0.2, 'ArrowDown', false)).toBe(0);
    expect(nudge(S['insulin-100u'], 98, 'ArrowUp', false)).toBe(100);
  });
  it('steps without floating-point drift', () => {
    let v = 0;
    for (let i = 0; i < 7; i += 1) v = step(S['std-3ml'], v, 1);
    expect(v).toBe(0.7);
    expect(step(S['std-10ml'], 10, 1)).toBe(10);
  });
});

describe('compare', () => {
  it('is right within half a graduation', () => {
    expect(compare(S['tb-1ml'], 0.45, 0.45)).toBe('right');
    expect(compare(S['tb-1ml'], 0.44, 0.45)).toBe('more');
    expect(compare(S['tb-1ml'], 0.46, 0.45)).toBe('less');
    expect(compare(S['std-3ml'], 0.1 + 0.2, 0.3)).toBe('right');
    expect(compare(S['insulin-100u'], 12, 14)).toBe('more');
  });
});

describe('magnifierWindow', () => {
  it('stays near the reading', () => {
    const w = magnifierWindow(S['tb-1ml'], 0.5);
    expect(w.hi - w.lo).toBe(10);
    expect(w.lo).toBeLessThanOrEqual(50);
    expect(w.hi).toBeGreaterThanOrEqual(50);
    expect(magnifierWindow(S['tb-1ml'], 0).lo).toBe(-1);
    expect(magnifierWindow(S['tb-1ml'], 1).hi).toBe(markCount(S['tb-1ml']) + 1);
  });
});

describe('Syringe component', () => {
  it('is a still picture without onChange', () => {
    const html = renderToStaticMarkup(createElement(Syringe, { spec: S['std-3ml'], value: 1.2, size: 'sm' }));
    expect(html).toContain('role="img"');
    expect(html).toContain('aria-label="3 mL syringe"');
    expect(html).toContain('data-testid="syringe-drawing"');
    expect(html).toContain('data-value="1.2"');
    expect(html).not.toContain('syringe-range');
    expect(html).not.toContain('style=');
  });
  it('has the controls with onChange', () => {
    const html = renderToStaticMarkup(createElement(Syringe, { spec: S['tb-1ml'], value: 0.45, onChange: () => undefined }));
    for (const t of ['syringe-range', 'syringe-minus', 'syringe-plus', 'syringe-reading', 'syringe-magnifier']) expect(html).toContain(`data-testid="${t}"`);
    expect(html).toContain('0.45 mL');
    expect(html).toContain('aria-label="Push in one mark"');
    expect(html).toContain('aria-label="Pull back one mark"');
    expect(html).toContain('aria-valuetext="0.45 mL"');
    expect(html).toContain('aria-live="polite"');
    expect(html).not.toContain('style=');
  });
});
