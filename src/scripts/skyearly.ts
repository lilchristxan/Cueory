import { fallbackPhase, type SkyFallbackPhase } from './sky/fallback';
import { placeForTimeZone } from './sky/place';
import { sunPosition } from './sky/sun';
import type { Body, Place } from './sky/types';

/**
 * Earliest client step for the still sky (#1545). Static HTML cannot know the
 * visitor's clock or time zone, so without JavaScript only the theme's day or
 * night gradient can show. Where JavaScript runs, this picks the real solar
 * phase (sunrise, dusk, ...) from the local clock before the renderer and the
 * full sky state load. No location lookup, permission request or network call.
 */
export interface EarlySkySources {
  sunPosition: (instant: Date, place: Place) => Body;
  placeForTimeZone: (timeZone?: string) => Place;
}

/** Local wall-clock fraction of the day; only used when the sun is due south or north. */
function localDayFraction(instant: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone, hourCycle: 'h23', hour: '2-digit', minute: '2-digit',
  }).formatToParts(instant);
  const part = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
  return (part('hour') * 60 + part('minute')) / 1440;
}

/**
 * The phase for this instant, or undefined when the visitor picked a theme
 * that the real sky would contradict (a picked theme shows its own day or
 * night sky, which the theme-based gradient already is).
 */
export function earlySkyPhase(
  instant: Date,
  timeZone: string,
  pickedTheme: 'light' | 'dark' | null,
  sources: EarlySkySources = { sunPosition, placeForTimeZone },
): SkyFallbackPhase | undefined {
  const sun = sources.sunPosition(instant, sources.placeForTimeZone(timeZone));
  if (pickedTheme === 'light' && sun.altitudeDeg <= 6) return undefined;
  if (pickedTheme === 'dark' && sun.altitudeDeg >= -6) return undefined;
  return fallbackPhase({
    sun,
    moon: { altitudeDeg: 0, azimuthDeg: 0, illuminatedFraction: 0, brightLimbAngleRad: 0 },
    weather: { cloud: 0, storm: 0, rain: 0, snow: 0, hail: 0 },
    dayFraction: localDayFraction(instant, timeZone),
    ink: sun.altitudeDeg < 4 ? 'light' : 'dark',
  });
}

/**
 * The ink the real sky will show first: a picked Light or Dark theme shows its own day or night sky, otherwise the
 * sun decides (the same 4 degree line as the still fallback). Setting it early means the matching wordmark is the
 * only one that ever shows, so the other palette's image is never fetched.
 */
export function earlySkyInk(
  instant: Date,
  timeZone: string,
  pickedTheme: 'light' | 'dark' | null,
  sources: EarlySkySources = { sunPosition, placeForTimeZone },
): 'light' | 'dark' {
  if (pickedTheme === 'light') return 'dark';
  if (pickedTheme === 'dark') return 'light';
  return sources.sunPosition(instant, sources.placeForTimeZone(timeZone)).altitudeDeg < 4 ? 'light' : 'dark';
}

/** Sets the phase on the still sky so sky.css selects its gradient. */
export function applyEarlySky(root: HTMLElement, instant = new Date()): void {
  const picked = root.ownerDocument.documentElement.getAttribute('data-theme');
  const phase = earlySkyPhase(
    instant,
    Intl.DateTimeFormat().resolvedOptions().timeZone,
    picked === 'light' || picked === 'dark' ? picked : null,
  );
  if (phase) root.setAttribute('data-sky-fallback', phase);
  const html = root.ownerDocument.documentElement;
  if (html.dataset.skyInk === undefined) {
    html.dataset.skyInk = earlySkyInk(
      instant,
      Intl.DateTimeFormat().resolvedOptions().timeZone,
      picked === 'light' || picked === 'dark' ? picked : null,
    );
  }
}
