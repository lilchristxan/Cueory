import { describe, expect, it } from 'vitest';
import { refractedAltitude, solarTimes, sunPosition } from '../../src/scripts/sky/sun';

// Published city/date rise, set, twilight and solar-noon altitude: Time and Date
// https://www.timeanddate.com/sun/usa/phoenix?month=12
// https://www.timeanddate.com/sun/uk/london?month=3&year=2026
// https://www.timeanddate.com/sun/australia/sydney?month=6
// https://www.timeanddate.com/sun/japan/tokyo?month=9
// https://www.timeanddate.com/sun/singapore/singapore?month=4
// https://www.timeanddate.com/sun/usa/new-york?month=7
// Times below are local civil times, offsets include DST where applicable.
// Independent positions at 12:00 civil time: Swiss Ephemeris 2.10 (Moshier),
// calc_ut(SUN, EQUATORIAL | MOSEPH) + azalt(EQU2HOR, sea level, 1013.25 hPa, 10 C).
// https://www.astro.com/swisseph/swephinfo_e.htm
const cases = [
  ['Phoenix', '2026-12-14', 33.4484, -112.074, '-07:00', 33.3, 33.0688, 173.6736,
    ['07:24', '17:21', '06:56', '17:49', '06:25', '18:20', '05:55', '18:50', '12:23']],
  ['London', '2026-03-20', 51.5074, -0.1278, '+00:00', 38.5, 38.4402, 177.4637,
    ['06:03', '18:13', '05:30', '18:46', '04:50', '19:26', '04:09', '20:07', '12:07']],
  ['Sydney', '2026-06-21', -33.8688, 151.2093, '+10:00', 32.7, 32.7140, 359.1521,
    ['06:59', '16:53', '06:32', '17:21', '06:00', '17:52', '05:30', '18:23', '11:56']],
  ['Tokyo', '2026-09-22', 35.6762, 139.6503, '+09:00', 54.7, 54.1732, 191.0370,
    ['05:28', '17:38', '05:03', '18:04', '04:33', '18:34', '04:03', '19:04', '11:34']],
  ['Singapore', '2026-04-28', 1.3521, 103.8198, '+08:00', 77.1, 70.0006, 49.4997,
    ['06:57', '19:06', '06:36', '19:28', '06:11', '19:52', '05:46', '20:17', '13:02']],
  ['New York', '2026-07-25', 40.7128, -74.006, '-04:00', 68.8, 64.9748, 143.0813,
    ['05:46', '20:18', '05:14', '20:49', '04:35', '21:28', '03:51', '22:12', '13:02']],
] as const;
const eventKeys = ['sunrise', 'sunset', 'civilDawn', 'civilDusk', 'nauticalDawn', 'nauticalDusk',
  'astronomicalDawn', 'astronomicalDusk', 'solarNoon'] as const;

describe('living sky sun (w1)', () => {
  for (const [city, day, latitudeDeg, longitudeDeg, offset, noonAlt, altitude, azimuth, times] of cases) {
    it(city + ': matches published events and independent solar coordinates', () => {
      const place = { latitudeDeg, longitudeDeg };
      const instant = new Date(day + 'T12:00:00' + offset);
      const events = solarTimes(instant, place);
      for (const [index, key] of eventKeys.entries()) {
        const actual = events[key];
        expect(actual, key).not.toBeNull();
        const expected = new Date(day + 'T' + times[index] + ':00' + offset);
        expect(Math.abs(actual!.getTime() - expected.getTime()), key).toBeLessThanOrEqual(120_000);
      }
      expect(Math.abs(sunPosition(events.solarNoon, place).altitudeDeg - noonAlt)).toBeLessThanOrEqual(0.3);
      const body = sunPosition(instant, place);
      expect(Math.abs(body.altitudeDeg - altitude)).toBeLessThanOrEqual(0.3);
      const azError = Math.abs(((body.azimuthDeg - azimuth + 540) % 360) - 180);
      expect(azError).toBeLessThanOrEqual(0.3);
    });
  }

  it('uses the reference refraction and leaves deep twilight unchanged', () => {
    expect(refractedAltitude(0)).toBeCloseTo(0.483, 3);
    expect(refractedAltitude(-2)).toBe(-2);
    expect(refractedAltitude(-18)).toBe(-18);
    expect(refractedAltitude(45)).toBeCloseTo(45.017, 3);
  });

  it('does not invent rise/set or twilight events during polar day/night', () => {
    const place = { latitudeDeg: 89, longitudeDeg: 0 };
    for (const day of ['2026-06-21', '2026-12-21']) {
      const events = solarTimes(new Date(day + 'T12:00:00Z'), place);
      for (const key of eventKeys) {
        if (key !== 'solarNoon') expect(events[key]).toBeNull();
      }
      expect(Number.isFinite(events.solarNoon.getTime())).toBe(true);
    }
  });

  // Seasonal crossings at the geographic poles can occur on either side
  // of transit. Their labels must follow the direction of solar altitude.
  it.each([
    [90, '2026-09-25', 'sunset', 'sunrise', false],
    [-90, '2026-09-20', 'sunrise', 'sunset', true],
    [90, '2026-01-28', 'astronomicalDawn', 'astronomicalDusk', true],
    [-90, '2026-04-05', 'civilDusk', 'civilDawn', false],
    [-90, '2026-08-21', 'nauticalDawn', 'nauticalDusk', true],
  ] as const)('labels the seasonal crossing at latitude %s on %s', (latitudeDeg, day, correct, wrong, rising) => {
    const place = { latitudeDeg, longitudeDeg: 0 };
    const events = solarTimes(new Date(day + 'T12:00:00Z'), place);
    expect(events[wrong]).toBeNull();
    const crossing = events[correct];
    expect(crossing).not.toBeNull();
    const ms = crossing!.getTime();
    const before = sunPosition(new Date(ms - 60_000), place).altitudeDeg;
    const after = sunPosition(new Date(ms + 60_000), place).altitudeDeg;
    expect(after > before).toBe(rising);
  });

  // A short polar day can start and end on the same side of transit. Both
  // endpoints of that half-day are below the horizon, so transit alone is not
  // a valid bracket for either crossing.
  it.each([
    [89.87, '2026-09-25', 'before'],
    [-89.87, '2026-09-20', 'after'],
  ] as const)('finds both horizon crossings at latitude %s on %s, %s transit', (latitudeDeg, day, side) => {
    const place = { latitudeDeg, longitudeDeg: 0 };
    const { sunrise, sunset, solarNoon } = solarTimes(new Date(day + 'T12:00:00Z'), place);
    expect(sunrise).not.toBeNull();
    expect(sunset).not.toBeNull();
    const rise = sunrise!.getTime(), set = sunset!.getTime(), noon = solarNoon.getTime();
    expect(rise).toBeLessThan(set);
    if (side === 'before') expect(set).toBeLessThan(noon);
    else expect(rise).toBeGreaterThan(noon);
    const horizon = refractedAltitude(-0.833);
    for (const [time, rising] of [[rise, true], [set, false]] as const) {
      const before = sunPosition(new Date(time - 60_000), place).altitudeDeg;
      const after = sunPosition(new Date(time + 60_000), place).altitudeDeg;
      expect(rising ? before < horizon && after > horizon : before > horizon && after < horizon).toBe(true);
    }
  });

  it('uses absolute instants and handles eastern longitude across UTC midnight', () => {
    const place = { latitudeDeg: 1.8721, longitudeDeg: -157.4278 };
    const events = solarTimes(new Date('2026-04-28T12:00:00+14:00'), place);
    expect(events.sunrise!.getTime()).toBeLessThan(events.solarNoon.getTime());
    expect(events.sunset!.getTime()).toBeGreaterThan(events.solarNoon.getTime());
    // The same absolute instant must not depend on its ISO offset spelling.
    expect(sunPosition(new Date('2026-04-28T12:00:00+14:00'), place))
      .toEqual(sunPosition(new Date('2026-04-27T22:00:00Z'), place));
  });
});
