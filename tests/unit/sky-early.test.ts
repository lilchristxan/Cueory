import { describe, expect, it } from 'vitest';
import { earlySkyInk, earlySkyPhase, type EarlySkySources } from '../../src/scripts/skyearly';
import * as sun from '../../src/scripts/sky/sun';

const place = { latitudeDeg: 33.4, longitudeDeg: -112 };
const real: EarlySkySources = { sunPosition: sun.sunPosition, placeForTimeZone: () => place };
const fixed = (altitudeDeg: number, azimuthDeg: number): EarlySkySources => ({
  sunPosition: () => ({ altitudeDeg, azimuthDeg }),
  placeForTimeZone: () => place,
});
const at = new Date('2026-06-21T12:00:00Z');

describe('earliest still-sky phase', () => {
  it('selects day at local noon', () => {
    expect(earlySkyPhase(new Date('2026-06-21T19:30:00Z'), 'America/Phoenix', null, real)).toBe('day');
  });

  it('selects night in the small hours', () => {
    expect(earlySkyPhase(new Date('2026-06-21T09:00:00Z'), 'America/Phoenix', null, real)).toBe('night');
  });

  it('selects sunrise from the local solar position, not only day or night', () => {
    expect(earlySkyPhase(at, 'America/Phoenix', null, fixed(1, 70))).toBe('sunrise');
    expect(earlySkyPhase(at, 'America/Phoenix', null, fixed(1, 290))).toBe('sunset');
  });

  it('leaves the theme gradient when a picked theme contradicts the real sky', () => {
    expect(earlySkyPhase(at, 'America/Phoenix', 'dark', fixed(40, 180))).toBeUndefined();
    expect(earlySkyPhase(at, 'America/Phoenix', 'light', fixed(-30, 0))).toBeUndefined();
    expect(earlySkyPhase(at, 'America/Phoenix', 'light', fixed(40, 180))).toBe('day');
  });
});

describe('earliest sky ink', () => {
  it('follows the sun below 4 degrees, and a picked theme shows its own sky', () => {
    expect(earlySkyInk(at, 'America/Phoenix', null, fixed(30, 180))).toBe('dark');
    expect(earlySkyInk(at, 'America/Phoenix', null, fixed(3, 180))).toBe('light');
    expect(earlySkyInk(at, 'America/Phoenix', null, fixed(-20, 0))).toBe('light');
    expect(earlySkyInk(at, 'America/Phoenix', 'light', fixed(-20, 0))).toBe('dark');
    expect(earlySkyInk(at, 'America/Phoenix', 'dark', fixed(30, 180))).toBe('light');
  });
});
