import { describe, expect, it, vi } from 'vitest';
import { buildSkyState, type SkyEphemeris } from '../../src/scripts/sky/state';
import type { Body, Moon, Place, Weather } from '../../src/scripts/sky/types';
import type { ThemeChoice } from '../../src/scripts/theme';

const place: Place = { latitudeDeg: 33.4255, longitudeDeg: -111.94 };
const fair: Weather = { cloud: 0.3, storm: 0, rain: 0, snow: 0, hail: 0 };
const zone = 'America/Phoenix';
const actual = new Date('2026-12-14T15:24:00.000Z');
const localMidday = new Date('2026-12-14T19:00:00.000Z');
const noon = new Date('2026-12-14T19:22:12.000Z');
const sunset = new Date('2026-12-15T00:20:00.000Z');
const night = new Date('2026-12-15T01:50:00.000Z');

function fixture(altitudeDeg: number, sunsetTime: Date | null = sunset) {
  const sunPosition = vi.fn((instant: Date, _place: Place): Body => ({
    altitudeDeg: instant.getTime() === actual.getTime() ? altitudeDeg
      : instant.getTime() === noon.getTime() ? 33 : -18,
    azimuthDeg: 180,
  }));
  const moonPosition = vi.fn((instant: Date, _place: Place): Moon => ({
    altitudeDeg: 20,
    azimuthDeg: 200,
    illuminatedFraction: instant.getTime() === night.getTime() ? 0.42 : 0.4,
    brightLimbAngleRad: 0.7,
  }));
  const solarTimes = vi.fn((_instant: Date, _place: Place, _timeZone: string) => ({
    solarNoon: noon, sunset: sunsetTime,
  }));
  const ephemeris: SkyEphemeris = { sunPosition, moonPosition, solarTimes };
  return { ephemeris, sunPosition, moonPosition, solarTimes };
}

describe('living sky state (w12)', () => {
  it.each([-25, -6, 0, 6, 30])('device follows actual sun and moon at %s°', (altitude) => {
    const f = fixture(altitude);
    const sky = buildSkyState(actual, place, fair, 'device', f.ephemeris, zone);
    expect(sky.sun.altitudeDeg).toBe(altitude);
    expect(sky.moon.illuminatedFraction).toBe(0.4);
    expect(sky.dayFraction).toBeCloseTo(8.4 / 24, 12);
    expect(f.sunPosition).toHaveBeenCalledExactlyOnceWith(actual, place);
    expect(f.moonPosition).toHaveBeenCalledExactlyOnceWith(actual, place);
    expect(f.solarTimes).not.toHaveBeenCalled();
  });

  it.each([6.0001, 30])('Light follows real sky strictly above 6° (%s)', (altitude) => {
    const f = fixture(altitude);
    const sky = buildSkyState(actual, place, fair, 'light', f.ephemeris, zone);
    expect(sky.sun.altitudeDeg).toBe(altitude);
    expect(f.solarTimes).not.toHaveBeenCalled();
    expect(f.moonPosition).toHaveBeenCalledExactlyOnceWith(actual, place);
  });

  it.each([6, 5.9999, 0, -25])('Light pins to today’s solar noon at %s°', (altitude) => {
    const f = fixture(altitude);
    const sky = buildSkyState(actual, place, fair, 'light', f.ephemeris, zone);
    expect(f.solarTimes).toHaveBeenCalledExactlyOnceWith(localMidday, place, zone);
    expect(f.sunPosition).toHaveBeenLastCalledWith(noon, place);
    expect(f.moonPosition).toHaveBeenCalledExactlyOnceWith(noon, place);
    expect(sky.sun.altitudeDeg).toBe(33);
    expect(sky.dayFraction).toBeCloseTo((12 * 3600 + 22 * 60 + 12) / 86400, 12);
    expect(sky.ink).toBe('dark');
  });

  it.each([-6.0001, -25])('Dark follows real sky strictly below -6° (%s)', (altitude) => {
    const f = fixture(altitude);
    const sky = buildSkyState(actual, place, fair, 'dark', f.ephemeris, zone);
    expect(sky.sun.altitudeDeg).toBe(altitude);
    expect(f.solarTimes).not.toHaveBeenCalled();
    expect(f.moonPosition).toHaveBeenCalledExactlyOnceWith(actual, place);
  });

  it.each([-6, -5.9999, 0, 35])('Dark pins to tonight’s real moon and sunset plus 90 min at %s°', (altitude) => {
    const f = fixture(altitude);
    const sky = buildSkyState(actual, place, fair, 'dark', f.ephemeris, zone);
    expect(f.solarTimes).toHaveBeenCalledExactlyOnceWith(localMidday, place, zone);
    expect(f.sunPosition).toHaveBeenLastCalledWith(night, place);
    expect(f.moonPosition).toHaveBeenCalledExactlyOnceWith(night, place);
    expect(sky.moon.illuminatedFraction).toBe(0.42);
    expect(sky.sun.altitudeDeg).toBe(-18);
    expect(sky.dayFraction).toBeCloseTo((18 * 60 + 50) / 1440, 12);
    expect(sky.ink).toBe('light');
  });

  it('uses solar midnight when there is no sunset and Dark must pin', () => {
    const f = fixture(12, null);
    buildSkyState(actual, place, fair, 'dark', f.ephemeris, zone);
    const midnight = new Date(noon.getTime() + 12 * 3600_000);
    expect(f.moonPosition).toHaveBeenCalledExactlyOnceWith(midnight, place);
  });

  it.each([
    [3.9999, 0, 'light'],
    [4, 0, 'dark'],
    [20, 0.6, 'dark'],
    [20, 0.6001, 'light'],
    [3, 1, 'light'],
  ] as const)('reference ink at altitude %s and storm %s is %s', (altitude, storm, ink) => {
    const f = fixture(altitude);
    expect(buildSkyState(actual, place, { ...fair, storm }, 'device', f.ephemeris, zone).ink).toBe(ink);
  });

  it.each(['device', 'light', 'dark'] as const)('keeps live weather on the %s clock', (theme: ThemeChoice) => {
    const f = fixture(0);
    const weather: Weather = { cloud: 1, storm: 0.8, rain: 0.5, snow: 0.2, hail: 0.1 };
    const sky = buildSkyState(actual, place, weather, theme, f.ephemeris, zone);
    expect(sky.weather).toEqual(weather);
    expect(sky.weather).not.toBe(weather);
    expect(sky.ink).toBe('light');
  });

  it('wraps local midnight rather than UTC midnight and retains milliseconds', () => {
    const f = fixture(0);
    const before = new Date('2026-12-15T06:59:59.500Z');
    const after = new Date('2026-12-15T07:00:00.000Z');
    expect(buildSkyState(before, place, fair, 'device', f.ephemeris, zone).dayFraction)
      .toBeCloseTo(86399.5 / 86400, 12);
    expect(buildSkyState(after, place, fair, 'device', f.ephemeris, zone).dayFraction).toBe(0);
  });

  it('uses the local civil clock across DST rather than elapsed UTC day hours', () => {
    const f = fixture(0);
    const before = new Date('2026-03-08T06:59:59Z');
    const after = new Date('2026-03-08T07:00:00Z');
    expect(buildSkyState(before, place, fair, 'device', f.ephemeris, 'America/New_York').dayFraction)
      .toBeCloseTo(7199 / 86400, 12);
    expect(buildSkyState(after, place, fair, 'device', f.ephemeris, 'America/New_York').dayFraction).toBe(3 / 24);
  });

  it('anchors the pin to the local civil date even after UTC midnight', () => {
    const f = fixture(0);
    const lateEvening = new Date('2026-12-15T06:30:00Z');
    buildSkyState(lateEvening, place, fair, 'light', f.ephemeris, zone);
    expect(f.solarTimes).toHaveBeenCalledExactlyOnceWith(localMidday, place, zone);
  });

  it.each([
    ['2026-03-08T06:59:59Z', '2026-03-08T16:00:00Z'],
    ['2026-11-01T05:59:59Z', '2026-11-01T17:00:00Z'],
  ])('anchors local midday across a DST transition (%s)', (before, midday) => {
    const f = fixture(0);
    f.solarTimes.mockReturnValueOnce({ solarNoon: new Date(midday), sunset: null });
    buildSkyState(new Date(before), place, fair, 'light', f.ephemeris, 'America/New_York');
    expect(f.solarTimes).toHaveBeenCalledExactlyOnceWith(new Date(midday), place, 'America/New_York');
  });

  it.each([
    ['light', -1], ['light', 1], ['dark', -1], ['dark', 1],
  ] as const)('selects the civil-date transit for %s when the first mean-solar day is off by %s', (theme, dayOffset) => {
    const f = fixture(0);
    const offset = dayOffset * 86_400_000;
    f.solarTimes.mockReturnValueOnce({
      solarNoon: new Date(noon.getTime() + offset),
      sunset: new Date(sunset.getTime() + offset),
    });
    const state = buildSkyState(actual, place, fair, theme, f.ephemeris, zone);
    const displayed = theme === 'light' ? noon : night;
    expect(f.solarTimes).toHaveBeenCalledTimes(2);
    expect(f.solarTimes).toHaveBeenNthCalledWith(1, localMidday, place, zone);
    expect(f.solarTimes).toHaveBeenNthCalledWith(2, new Date(localMidday.getTime() - offset), place, zone);
    expect(f.sunPosition).toHaveBeenLastCalledWith(displayed, place);
    expect(f.moonPosition).toHaveBeenCalledExactlyOnceWith(displayed, place);
    expect(state.moon.illuminatedFraction).toBe(theme === 'light' ? 0.4 : 0.42);
  });

  it.each([
    ['2026-12-15T07:10:00Z', '2026-12-14T06:59:00Z', '2026-12-14T06:59:00Z'],
    ['2026-12-15T07:01:00Z', '2026-12-14T06:50:00Z', '2026-12-15T07:01:00Z'],
  ])('uses the closer transit if neither is on the civil date (%s)', (first, adjacent, nearest) => {
    const f = fixture(0);
    f.solarTimes.mockReturnValueOnce({ solarNoon: new Date(first), sunset: null });
    f.solarTimes.mockReturnValueOnce({ solarNoon: new Date(adjacent), sunset: null });
    buildSkyState(actual, place, fair, 'dark', f.ephemeris, zone);
    const displayed = new Date(new Date(nearest).getTime() + 12 * 3600_000);
    expect(f.solarTimes).toHaveBeenCalledTimes(2);
    expect(f.solarTimes).toHaveBeenNthCalledWith(1, localMidday, place, zone);
    expect(f.solarTimes).toHaveBeenNthCalledWith(2, new Date(localMidday.getTime() - 86_400_000), place, zone);
    expect(f.sunPosition).toHaveBeenLastCalledWith(displayed, place);
    expect(f.moonPosition).toHaveBeenCalledExactlyOnceWith(displayed, place);
  });

  it('passes exact coordinates through without rounding or changing the supplied instant', () => {
    const f = fixture(0);
    const exact = { latitudeDeg: 33.4255123, longitudeDeg: -111.9400123 };
    const timestamp = actual.getTime();
    buildSkyState(actual, exact, fair, 'light', f.ephemeris, zone);
    expect(f.solarTimes).toHaveBeenCalledExactlyOnceWith(localMidday, exact, zone);
    expect(f.sunPosition).toHaveBeenLastCalledWith(noon, exact);
    expect(f.moonPosition).toHaveBeenCalledExactlyOnceWith(noon, exact);
    expect(actual.getTime()).toBe(timestamp);
  });
});
