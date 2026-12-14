import type { ThemeChoice } from '../theme';
import type { Body, Moon, Place, SkyState, Weather } from './types';

/**
 * Astronomy adapters for packages 1 and 2. The calendar day used by solarTimes
 * is the day of instant in timeZone, not the UTC calendar day.
 * A missing sunset (polar day/night) is represented by null.
 * Keep this module independent of the astronomy implementations so the clock
 * and theme rules can be tested without approximating the ephemerides.
 */
export type SkyEphemeris = {
  sunPosition: (instant: Date, place: Place) => Body;
  moonPosition: (instant: Date, place: Place) => Moon;
  solarTimes: (
    instant: Date,
    place: Place,
    timeZone: string,
  ) => { solarNoon: Date; sunset: Date | null };
};

const MINUTE_MS = 60_000;
const DAY_SECONDS = 86_400;

/** The reference's H/24, using the displayed instant's local wall clock. */
function dayFraction(instant: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    hourCycle: 'h23',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(instant);
  const hour = Number(parts.find((part) => part.type === 'hour')?.value);
  const minute = Number(parts.find((part) => part.type === 'minute')?.value);
  const second = Number(parts.find((part) => part.type === 'second')?.value);
  return (hour * 3600 + minute * 60 + second + instant.getUTCMilliseconds() / 1000) / DAY_SECONDS;
}

/**
 * Build one coherent frame from the real instant and exact supplied place.
 * The Dec 14 update supersedes the reference's original unconditional pins.
 * Current weather remains current even when the astronomical clock is pinned.
 * No timers, browser storage, location lookup, or network access here.
 */
export function buildSkyState(
  instant: Date,
  place: Place,
  weather: Weather,
  theme: ThemeChoice,
  ephemeris: SkyEphemeris,
  timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone,
): SkyState {
  const actualSun = ephemeris.sunPosition(instant, place);
  let displayedInstant = instant;

  if (
    (theme === 'light' && actualSun.altitudeDeg <= 6) ||
    (theme === 'dark' && actualSun.altitudeDeg >= -6)
  ) {
    const { solarNoon, sunset } = ephemeris.solarTimes(instant, place, timeZone);
    if (theme === 'light') {
      displayedInstant = solarNoon;
    } else {
      // If there is no sunset, use local solar midnight (the lowest-sun
      // part of a polar day) rather than inventing a sunset or a fake sky.
      displayedInstant = new Date(
        sunset === null ? solarNoon.getTime() + 720 * MINUTE_MS : sunset.getTime() + 90 * MINUTE_MS,
      );
    }
  }

  const sun = displayedInstant === instant ? actualSun : ephemeris.sunPosition(displayedInstant, place);
  const moon = ephemeris.moonPosition(displayedInstant, place);
  // Reference: dark overlay when e < 4 || w[1] > .6; ink names describe text, not background.
  const ink = sun.altitudeDeg < 4 || weather.storm > 0.6 ? 'light' : 'dark';

  return { sun, moon, weather: { ...weather }, dayFraction: dayFraction(displayedInstant, timeZone), ink };
}
