import { describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_ROUNDING, ROUNDING_ROWS, ROUNDING_STORAGE_KEY, formatRounded, injectionUnit, loadRounding, roundFor, roundTo, sameAnswer,
  sanitizeRounding, saveRounding,
} from '../../src/lib/math-board/rounding';

const memory = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), m };
};

describe('rounding', () => {
  it('rounds half up and fixes binary noise', () => {
    expect(roundTo(1.005, 'hundredth')).toBe(1.01);
    expect(roundTo(31.25, 'whole')).toBe(31);
    expect(roundTo(0.25, 'tenth')).toBe(0.3);
    expect(roundTo(-2.5, 'whole')).toBe(-3);
  });
  it('formats with the decimals the mode asks for', () => {
    expect(formatRounded(10, 'tenth')).toBe('10.0');
    expect(formatRounded(31.25, 'whole')).toBe('31');
    expect(formatRounded(0.456, 'hundredth')).toBe('0.46');
  });
  it('has a default first option for every row', () => {
    for (const r of ROUNDING_ROWS) expect(DEFAULT_ROUNDING[r.unit]).toBe(r.options[0]!.mode);
    expect(roundFor('gtt', 31.25)).toBe(31);
  });
  it('picks the injection row by volume', () => {
    expect(injectionUnit(0.5)).toBe('injUnder1');
    expect(injectionUnit(1)).toBe('inj1Up');
  });
  it('accepts a typed answer that matches the rounded target, extra zeros allowed', () => {
    expect(sameAnswer('10', 10, 'tenth')).toBe(true);
    expect(sameAnswer('10.0', 10, 'whole')).toBe(true);
    expect(sameAnswer('31', 31.25, 'whole')).toBe(true);
    expect(sameAnswer('31.2', 31.25, 'whole')).toBe(false);
    expect(sameAnswer('', 1, 'whole')).toBe(false);
    expect(sameAnswer('abc', 1, 'whole')).toBe(false);
    expect(sameAnswer('1,000', 1000, 'whole')).toBe(true);
  });
});

describe('rounding settings storage', () => {
  it('round trips through storage', () => {
    const s = memory();
    const next = { ...DEFAULT_ROUNDING, oral: 'whole' as const };
    expect(saveRounding(next, s)).toBe(true);
    expect(s.m.has(ROUNDING_STORAGE_KEY)).toBe(true);
    expect(loadRounding(s)).toEqual(next);
  });
  it('cleans unknown units and choices', () => {
    expect(sanitizeRounding({ oral: 'whole', gtt: 'hundredth', bogus: 'x' })).toEqual({ ...DEFAULT_ROUNDING, oral: 'whole' });
    expect(sanitizeRounding(null)).toEqual(DEFAULT_ROUNDING);
    expect(sanitizeRounding('text')).toEqual(DEFAULT_ROUNDING);
  });
  it('survives broken JSON, a throwing store and no store', () => {
    const bad = { getItem: () => '{nope', setItem: () => undefined };
    expect(loadRounding(bad)).toEqual(DEFAULT_ROUNDING);
    const throwing = { getItem: () => { throw new Error('denied'); }, setItem: () => { throw new Error('full'); } };
    expect(loadRounding(throwing)).toEqual(DEFAULT_ROUNDING);
    expect(saveRounding(DEFAULT_ROUNDING, throwing)).toBe(false);
    expect(saveRounding(DEFAULT_ROUNDING, null)).toBe(false);
  });
  it('does not throw when touching localStorage itself throws', () => {
    vi.stubGlobal('localStorage', { get getItem() { throw new Error('blocked'); } });
    expect(() => loadRounding()).not.toThrow();
    vi.unstubAllGlobals();
  });
});
