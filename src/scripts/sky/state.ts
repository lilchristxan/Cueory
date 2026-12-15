import type { ThemeChoice } from '../theme';
import type { Body, Moon, Place, SkyState, Weather } from './types';

/**
 * Astronomy adapters for packages 1 and 2. Pass W1's solarTimes directly:
 * its argument is anchored to local civil midday so a mean-solar calendar
 * date (or the UTC date) cannot accidentally select yesterday or tomorrow.
 * A missing sunset (polar day/night) is represented by null.
 * Keep this module independent of the astronomy implementations so the clock
 * and theme rules can be tested without approximating the ephemerides.
 */
export type SkyEphemeris = {
  sunPosition: (instant: Date, place: Place) => Body;
  moonPosition: (instant: Date, place: Place) => Moon;
  solarTimes: (
    localMidday: Date,
    place: Place,
    timeZone: string,
  ) => { solarNoon: Date; sunset: Date | null };
};

const MINUTE_MS = 60_000;
const DAY_MS = 86_400_000;

function localClockMilliseconds(instant: Date, clock: Intl.DateTimeFormat): number {
  const parts = clock.formatToParts(instant);
  const hour = Number(parts.find((part) => part.type === 'hour')?.value);
  const minute = Number(parts.find((part) => part.type === 'minute')?.value);
  const second = Number(parts.find((part) => part.type === 'second')?.value);
  return (hour * 3600 + minute * 60 + second) * 1000 + instant.getUTCMilliseconds();
}

/** Anchor the local civil date near transit, including when DST changes before noon. */
function localMidday(instant: Date, clock: Intl.DateTimeFormat): Date {
  const approx = new Date(instant.getTime() + DAY_MS / 2 - localClockMilliseconds(instant, clock));
  return new Date(approx.getTime() + DAY_MS / 2 - localClockMilliseconds(approx, clock));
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
  const clock = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    hourCycle: 'h23',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
  const actualSun = ephemeris.sunPosition(instant, place);
  let displayedInstant = instant;

  if (
    (theme === 'light' && actualSun.altitudeDeg <= 6) ||
    (theme === 'dark' && actualSun.altitudeDeg >= -6)
  ) {
    const midday = localMidday(instant, clock);
    let times = ephemeris.solarTimes(midday, place, timeZone);
    const civilDate = new Intl.DateTimeFormat('en-CA', {
      timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
    });
    const today = civilDate.format(instant);
    if (civilDate.format(times.solarNoon) !== today) {
      const adjacent = new Date(midday.getTime() + (times.solarNoon > midday ? -DAY_MS : DAY_MS));
      const candidate = ephemeris.solarTimes(adjacent, place, timeZone);
      if (civilDate.format(candidate.solarNoon) === today ||
          Math.abs(+candidate.solarNoon - +midday) < Math.abs(+times.solarNoon - +midday)) {
        times = candidate;
      }
    }
    const { solarNoon, sunset } = times;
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

  // The reference's H/24 uses the displayed instant's local wall clock.
  const dayFraction = localClockMilliseconds(displayedInstant, clock) / DAY_MS;
  return { sun, moon, weather: { ...weather }, dayFraction, ink };
}
