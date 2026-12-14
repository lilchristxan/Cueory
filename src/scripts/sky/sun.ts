import type { Body, Place } from './types';

const DEG = Math.PI / 180;
const DAY = 86_400_000;
const MINUTE = 60_000;
const wrap = (x: number, period: number) => ((x % period) + period) % period;
const sin = (x: number) => Math.sin(x * DEG);
const cos = (x: number) => Math.cos(x * DEG);

// Meeus/NOAA solar coordinates and equation of time:
// https://gml.noaa.gov/grad/solcalc/calcdetails.html
// Longitude is positive east. All instants are absolute UTC milliseconds.
function solarElements(ms: number) {
  const t = (ms / DAY + 2440587.5 - 2451545) / 36525;
  const l = wrap(280.46646 + t * (36000.76983 + t * 0.0003032), 360);
  const m = 357.52911 + t * (35999.05029 - 0.0001537 * t);
  const e = 0.016708634 - t * (0.000042037 + 0.0000001267 * t);
  const c = sin(m) * (1.914602 - t * (0.004817 + 0.000014 * t))
    + sin(2 * m) * (0.019993 - 0.000101 * t) + sin(3 * m) * 0.000289;
  const omega = 125.04 - 1934.136 * t;
  const lambda = l + c - 0.00569 - 0.00478 * sin(omega);
  const epsilon = 23 + (26 + (21.448 - t * (46.815 + t * (0.00059 - 0.001813 * t))) / 60) / 60
    + 0.00256 * cos(omega);
  const y = Math.tan(epsilon * DEG / 2) ** 2;
  const equationMinutes = 4 / DEG * (y * sin(2 * l) - 2 * e * sin(m)
    + 4 * e * y * sin(m) * cos(2 * l) - 0.5 * y * y * sin(4 * l)
    - 1.25 * e * e * sin(2 * m));
  return { declination: Math.asin(sin(epsilon) * sin(lambda)) / DEG, equationMinutes };
}

function geometricPosition(ms: number, place: Place): Body {
  const { declination, equationMinutes } = solarElements(ms);
  const ha = wrap(ms / MINUTE + equationMinutes + 4 * place.longitudeDeg, 1440) / 4 - 180;
  const lat = place.latitudeDeg;
  const vertical = sin(lat) * sin(declination) + cos(lat) * cos(declination) * cos(ha);
  const north = cos(lat) * sin(declination) - sin(lat) * cos(declination) * cos(ha);
  const east = -sin(ha) * cos(declination);
  return {
    altitudeDeg: Math.asin(Math.max(-1, Math.min(1, vertical))) / DEG,
    azimuthDeg: wrap(Math.atan2(east, north) / DEG, 360),
  };
}

// Approved rendering's refraction, in degrees. Do not apply to event thresholds:
// sunrise/set already include refraction and the solar radius; twilight is geometric.
export function refractedAltitude(altitudeDeg: number): number {
  return altitudeDeg > -2
    ? altitudeDeg + 1.02 / Math.tan((altitudeDeg + 10.3 / (altitudeDeg + 5.11)) * DEG) / 60
    : altitudeDeg;
}

/** Apparent centre of the Sun, azimuth clockwise from true north. */
export function sunPosition(instant: Date, place: Place): Body {
  const body = geometricPosition(instant.getTime(), place);
  return { ...body, altitudeDeg: refractedAltitude(body.altitudeDeg) };
}

// Refine apparent transit from mean solar transit; equation of time varies over the day.
function transit(mean: number): number {
  let ms = mean;
  for (let i = 0; i < 3; i++) ms = mean - solarElements(ms).equationMinutes * MINUTE;
  return ms;
}

type Crossing = { time: Date; rising: boolean };

function crossing(start: number, end: number, place: Place, altitude: number): Crossing | null {
  let low = start;
  let high = end;
  const above = (ms: number) => geometricPosition(ms, place).altitudeDeg >= altitude;
  const initial = above(low);
  if (initial === above(high)) return null;
  while (high - low > 1000) {
    const mid = (low + high) / 2;
    if (above(mid) === initial) low = mid;
    else high = mid;
  }
  return { time: new Date((low + high) / 2), rising: !initial };
}

/**
 * Events for the place's mean-solar calendar day containing instant, as absolute Dates.
 * Call with local midday to select a particular civil date (including DST/date-line zones).
 * A missing crossing is null (e.g. polar day/night); no fabricated sunrise or sunset.
 * Standard sea-level horizons: -0.833° upper-limb rise/set, -6/-12/-18° twilight.
 */
export function solarTimes(instant: Date, place: Place) {
  const offset = place.longitudeDeg * 4 * MINUTE;
  const meanNoon = Math.floor((instant.getTime() + offset) / DAY) * DAY + DAY / 2 - offset;
  const noon = transit(meanNoon);
  const morning = transit(meanNoon - DAY / 2);
  const evening = transit(meanNoon + DAY / 2);
  // At a pole, declination can carry the Sun across a horizon in either
  // half of the solar day. Classify by actual crossing direction, not by
  // which side of transit it occurred on.
  const events = (alt: number) => {
    const first = crossing(morning, noon, place, alt);
    const second = crossing(noon, evening, place, alt);
    return {
      rise: first?.rising === true ? first.time : second?.rising === true ? second.time : null,
      set: first?.rising === false ? first.time : second?.rising === false ? second.time : null,
    };
  };
  const horizon = events(-0.833);
  const civil = events(-6);
  const nautical = events(-12);
  const astronomical = events(-18);
  return {
    solarNoon: new Date(noon),
    sunrise: horizon.rise, sunset: horizon.set,
    civilDawn: civil.rise, civilDusk: civil.set,
    nauticalDawn: nautical.rise, nauticalDusk: nautical.set,
    astronomicalDawn: astronomical.rise, astronomicalDusk: astronomical.set,
  };
}
