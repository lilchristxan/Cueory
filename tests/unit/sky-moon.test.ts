import { describe, expect, it } from 'vitest';
import { moonPosition } from '../../src/scripts/sky/moon';

const angleError = (a: number, b: number) => Math.abs(((a - b + 540) % 360) - 180);

describe('living sky lunar ephemeris (w2, #1545)', () => {
  // U.S. Naval Observatory Alt/Az table published in the NTSB docket:
  // https://data.ntsb.gov/Docket/Document/docBLOB?FileExtension=.PDF&FileName=Moon+Data-Master.PDF&ID=40479141
  // Las Cruces, 32°17′ N 106°55′ W, Oct 12 2017, UTC−6.
  const lasCruces = { latitudeDeg: 32 + 17 / 60, longitudeDeg: -106 - 55 / 60 };
  it.each([
    ['2017-10-12T06:00:00Z', -0.1, 67.0, 0.53],
    ['2017-10-12T09:00:00Z', 35.1, 88.4, 0.52],
    ['2017-10-12T13:00:00Z', 76.7, 173.6, 0.50],
    ['2017-10-12T20:00:00Z', 1.7, 290.9, 0.47],
  ] as const)('matches USNO Las Cruces at %s', (date, alt, az, lit) => {
    const moon = moonPosition(new Date(date), lasCruces);
    expect(Math.abs(moon.altitudeDeg - alt)).toBeLessThanOrEqual(1);
    expect(angleError(moon.azimuthDeg, az)).toBeLessThanOrEqual(1);
    expect(Math.abs(moon.illuminatedFraction - lit)).toBeLessThanOrEqual(0.03);
  });

  it('matches USNO celestial navigation data for Virginia Beach', () => {
    // https://aa.usno.navy.mil/api/celnav?date=2021-8-30&time=16:11&coords=36.8508,-75.2859
    // USNO center altitude = Hc minus parallax minus signed refraction correction;
    // semidiameter is excluded because we calculate the center, not lower limb.
    const expectedAltitude = 23.714523 - 0.832863 + 0.039346;
    const moon = moonPosition(new Date('2021-08-30T16:11:00Z'),
      { latitudeDeg: 36.8508, longitudeDeg: -75.2859 });
    expect(Math.abs(moon.altitudeDeg - expectedAltitude)).toBeLessThanOrEqual(1);
    expect(angleError(moon.azimuthDeg, 281.312787)).toBeLessThanOrEqual(1);
    expect(Math.abs(moon.illuminatedFraction - 0.47)).toBeLessThanOrEqual(0.03);
    // USNO geocentric Sun/Moon GHA difference = 89.245321° (Sun RA minus Moon RA).
    // With declinations 8.754095° and 22.638608°, Meeus ch. 48 gives 82.1953676°.
    expect(angleError(moon.brightLimbAngleRad * 180 / Math.PI, 82.1953676)).toBeLessThanOrEqual(1);
  });

  it('matches the published Meeus bright-limb and illumination example', () => {
    // Astronomical Algorithms example 48.a, reproduced in
    // https://pymeeus.readthedocs.io/en/latest/examples/ex-Moon.html
    const moon = moonPosition(new Date('1992-04-12T00:00:00Z'), { latitudeDeg: 0, longitudeDeg: 0 });
    expect(Math.abs(moon.illuminatedFraction - 0.6786)).toBeLessThanOrEqual(0.03);
    expect(angleError(moon.brightLimbAngleRad * 180 / Math.PI, 285.0)).toBeLessThanOrEqual(1);
  });

  it('moves with time and location without depending on the device time zone', () => {
    const instant = new Date('2026-12-14T23:30:00Z');
    const tempe = { latitudeDeg: 33.4255, longitudeDeg: -111.94 };
    const first = moonPosition(instant, tempe);
    expect(moonPosition(new Date('2026-12-14T16:30:00-07:00'), tempe)).toEqual(first);
    expect(Math.abs(moonPosition(new Date(instant.getTime() + 3600000), tempe).azimuthDeg
      - first.azimuthDeg)).toBeGreaterThan(1);
    expect(Math.abs(moonPosition(instant, { latitudeDeg: -33.9, longitudeDeg: 151.2 }).altitudeDeg
      - first.altitudeDeg)).toBeGreaterThan(1);
  });

  it('keeps all angles and phase finite at poles and on both sides of midnight', () => {
    for (const latitudeDeg of [-90, 0, 90]) {
      for (const longitudeDeg of [-180, 0, 180]) {
        for (const date of ['2026-12-14T23:59:59Z', '2026-12-15T00:00:00Z']) {
          const moon = moonPosition(new Date(date), { latitudeDeg, longitudeDeg });
          for (const value of Object.values(moon)) expect(Number.isFinite(value)).toBe(true);
          expect(moon.altitudeDeg).toBeGreaterThanOrEqual(-90);
          expect(moon.altitudeDeg).toBeLessThanOrEqual(90);
          expect(moon.azimuthDeg).toBeGreaterThanOrEqual(0);
          expect(moon.azimuthDeg).toBeLessThan(360);
          expect(moon.illuminatedFraction).toBeGreaterThanOrEqual(0);
          expect(moon.illuminatedFraction).toBeLessThanOrEqual(1);
          expect(moon.brightLimbAngleRad).toBeGreaterThanOrEqual(0);
          expect(moon.brightLimbAngleRad).toBeLessThan(2 * Math.PI);
        }
      }
    }
  });
});
