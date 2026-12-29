import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { applySkyFallback, fallbackPhase, fallbackWeather } from '../../src/scripts/sky/fallback';
import type { SkyState } from '../../src/scripts/sky/types';

function state(altitudeDeg: number, azimuthDeg = 90): SkyState {
  return {
    sun: { altitudeDeg, azimuthDeg },
    moon: { altitudeDeg: 0, azimuthDeg: 0, illuminatedFraction: 0.2, brightLimbAngleRad: 0 },
    weather: { cloud: 0, storm: 0, rain: 0, snow: 0, hail: 0 },
    dayFraction: 0.25,
    ink: altitudeDeg < 4 ? 'light' : 'dark',
  };
}

describe('still sky', () => {
  it.each([
    [-19, 'night'], [-18, 'astronomical'], [-12.01, 'astronomical'],
    [-12, 'nautical'], [-6.01, 'nautical'], [-6, 'dawn'],
    [-0.84, 'dawn'], [-0.83, 'sunrise'], [2.99, 'sunrise'], [3, 'day'],
    [85, 'day'],
  ])('selects the reference altitude phase at %s degrees', (altitude, expected) => {
    expect(fallbackPhase(state(altitude as number))).toBe(expected);
  });

  it('mirrors the morning colours for the western sky', () => {
    expect(fallbackPhase(state(-3, 270))).toBe('dusk');
    expect(fallbackPhase(state(0, 270))).toBe('sunset');
    expect(fallbackPhase(state(0, -90))).toBe('sunset');
  });

  it('uses actual solar altitude even when the visitor chooses a pinned theme', () => {
    expect(fallbackPhase({ ...state(50), dayFraction: 0 })).toBe('day');
    expect(fallbackPhase({ ...state(-25), dayFraction: 0.5 })).toBe('night');
    expect(fallbackPhase(state(Number.NaN))).toBe('night');
  });

  it('distinguishes east/west even near civil noon and across hemispheres', () => {
    expect(fallbackPhase({ ...state(0, 45), dayFraction: 0.55 })).toBe('sunrise');
    expect(fallbackPhase({ ...state(0, 315), dayFraction: 0.45 })).toBe('sunset');
  });

  it('retains weather darkening and prioritises storms', () => {
    const clear = state(30);
    expect(fallbackWeather(clear)).toBe('fair');
    expect(fallbackWeather({ ...clear, weather: { ...clear.weather, cloud: 0.9 } })).toBe('overcast');
    expect(fallbackWeather({ ...clear, weather: { ...clear.weather, snow: 1 } })).toBe('overcast');
    expect(fallbackWeather({ ...clear, weather: { ...clear.weather, storm: 0.61 } })).toBe('storm');
  });

  it('only updates attributes, including clearing previous weather and changing phase', () => {
    const element = { setAttribute: vi.fn() };
    const storm = state(0, 270);
    storm.weather.storm = 1;
    applySkyFallback(element, storm);
    applySkyFallback(element, state(35));
    expect(element.setAttribute.mock.calls).toEqual([
      ['data-sky-fallback', 'sunset'], ['data-sky-weather', 'storm'],
      ['data-sky-fallback', 'day'], ['data-sky-weather', 'fair'],
    ]);
  });

  it('has all eight token-backed gradient selectors with no animation or canvas dependency', () => {
    const css = readFileSync(new URL('../../src/styles/sky.css', import.meta.url), 'utf8');
    const tokens = readFileSync(new URL('../../src/styles/tokens.css', import.meta.url), 'utf8');
    for (const phase of ['night', 'astronomical', 'nautical', 'dawn', 'sunrise', 'day', 'sunset', 'dusk']) {
      expect(css).toContain(`[data-sky-fallback="${phase}"]`);
      expect(css).toContain(`var(--sky-${phase})`);
      expect(tokens).toContain(`--sky-${phase}:`);
    }
    expect(css).not.toMatch(/(?:animation|transition)\s*:/);
    expect(css).toContain('prefers-color-scheme: dark');
  });
});
