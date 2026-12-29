import type { Moon, Place } from './types';

const DEG = Math.PI / 180;
const wrap = (degrees: number) => ((degrees % 360) + 360) % 360;
const sin = (degrees: number) => Math.sin(degrees * DEG);
const cos = (degrees: number) => Math.cos(degrees * DEG);
const clamp = (x: number) => Math.max(-1, Math.min(1, x));
type Vector = readonly [number, number, number];

function eccentricAnomaly(mean: number, eccentricity: number): number {
  const m = wrap(mean) * DEG;
  let e = m;
  for (let i = 0; i < 5; i++) {
    e -= (e - eccentricity * Math.sin(e) - m) / (1 - eccentricity * Math.cos(e));
  }
  return e;
}

function equatorial(longitude: number, latitude: number, radius: number, obliquity: number): Vector {
  const x = radius * cos(latitude) * cos(longitude);
  const y = radius * cos(latitude) * sin(longitude);
  const z = radius * sin(latitude);
  return [x, y * cos(obliquity) - z * sin(obliquity), y * sin(obliquity) + z * cos(obliquity)];
}

function subtract(a: Vector, b: Vector): Vector {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

function dot(a: Vector, b: Vector): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function length(a: Vector): number {
  return Math.hypot(...a);
}

/**
 * Low-precision lunar ephemeris, using the orbital elements and leading lunar
 * perturbations published by Paul Schlyter:
 * https://www.stjarnhimlen.se/comp/ppcomp.html (sections 3–9).
 * Distances are in Earth equatorial radii; angles in degrees until rotation.
 * The UTC approximation is suitable for a visual sky, not navigation.
 */
function ephemeris(days: number): { moon: Vector; sun: Vector } {
  const node = wrap(125.1228 - 0.0529538083 * days);
  const inclination = 5.1454;
  const perigee = wrap(318.0634 + 0.1643573223 * days);
  const mm = wrap(115.3654 + 13.0649929509 * days);
  const ms = wrap(356.0470 + 0.9856002585 * days);
  const ws = wrap(282.9404 + 0.0000470935 * days);
  const sunMean = ms + ws;
  const moonMean = mm + perigee + node;
  const d = moonMean - sunMean;
  const f = moonMean - node;

  const eccentricity = 0.0549;
  const e = eccentricAnomaly(mm, eccentricity);
  const x = Math.cos(e) - eccentricity;
  const y = Math.sqrt(1 - eccentricity ** 2) * Math.sin(e);
  const v = Math.atan2(y, x) / DEG + perigee;
  const longitude = node + Math.atan2(sin(v) * cos(inclination), cos(v)) / DEG
    - 1.274 * sin(mm - 2 * d) + 0.658 * sin(2 * d) - 0.186 * sin(ms)
    - 0.059 * sin(2 * mm - 2 * d) - 0.057 * sin(mm - 2 * d + ms)
    + 0.053 * sin(mm + 2 * d) + 0.046 * sin(2 * d - ms)
    + 0.041 * sin(mm - ms) - 0.035 * sin(d) - 0.031 * sin(mm + ms)
    - 0.015 * sin(2 * f - 2 * d) + 0.011 * sin(mm - 4 * d);
  const latitude = Math.asin(sin(v) * sin(inclination)) / DEG
    - 0.173 * sin(f - 2 * d) - 0.055 * sin(mm - f - 2 * d)
    - 0.046 * sin(mm + f - 2 * d) + 0.033 * sin(f + 2 * d) + 0.017 * sin(2 * mm + f);
  const radius = 60.2666 * Math.hypot(x, y) - 0.58 * cos(mm - 2 * d) - 0.46 * cos(2 * d);

  const se = 0.016709 - 1.151e-9 * days;
  const es = eccentricAnomaly(ms, se);
  const sx = Math.cos(es) - se;
  const sy = Math.sqrt(1 - se ** 2) * Math.sin(es);
  const solarLongitude = Math.atan2(sy, sx) / DEG + ws;
  const obliquity = 23.4393 - 3.563e-7 * days;
  return {
    moon: equatorial(longitude, latitude, radius, obliquity),
    sun: equatorial(solarLongitude, 0, Math.hypot(sx, sy) * (149597870.7 / 6378.137), obliquity),
  };
}

/**
 * Apparent altitude (including the approved reference's refraction), azimuth
 * clockwise from true north, and standard geocentric disk illumination and
 * bright-limb position angle (radians eastward from celestial north, 0..2π).
 * The latter is an astronomical position angle, not a canvas rotation.
 * Position includes lunar parallax at the supplied observer coordinates.
 * All calculations are local, deterministic and independent of device time zone.
 */
export function moonPosition(instant: Date, place: Place): Moon {
  const jd = instant.getTime() / 86400000 + 2440587.5;
  const days = jd - 2451543.5;
  const { moon, sun } = ephemeris(days);
  const lat = place.latitudeDeg;
  const t = (jd - 2451545) / 36525;
  const sidereal = wrap(280.46061837 + 360.98564736629 * (jd - 2451545)
    + 0.000387933 * t * t - t ** 3 / 38710000 + place.longitudeDeg);

  // WGS84 ellipsoid, zero elevation. Subtract the observer vector for parallax.
  const e2 = 0.00669437999014;
  const n = 1 / Math.sqrt(1 - e2 * sin(lat) ** 2);
  const observer: Vector = [
    n * cos(lat) * cos(sidereal),
    n * cos(lat) * sin(sidereal),
    n * (1 - e2) * sin(lat),
  ];
  const top = subtract(moon, observer);
  const east = dot(top, [-sin(sidereal), cos(sidereal), 0]);
  const north = dot(top, [-sin(lat) * cos(sidereal), -sin(lat) * sin(sidereal), cos(lat)]);
  const up = dot(top, [cos(lat) * cos(sidereal), cos(lat) * sin(sidereal), sin(lat)]);
  let altitudeDeg = Math.atan2(up, Math.hypot(east, north)) / DEG;
  if (altitudeDeg > -2) {
    altitudeDeg += 1.02 / Math.tan((altitudeDeg + 10.3 / (altitudeDeg + 5.11)) * DEG) / 60;
  }
  altitudeDeg = Math.min(90, altitudeDeg);
  const azimuthDeg = wrap(Math.atan2(east, north) / DEG);

  // Phase angle at the Moon, with the finite distance to the Sun included.
  const toSun = subtract(sun, moon);
  const toEarth: Vector = [-moon[0], -moon[1], -moon[2]];
  const illuminatedFraction = (1 + clamp(dot(toSun, toEarth) / (length(toSun) * length(toEarth)))) / 2;

  // Meeus, Astronomical Algorithms, ch. 48: position angle of the bright limb.
  const ra = Math.atan2(moon[1], moon[0]);
  const dec = Math.atan2(moon[2], Math.hypot(moon[0], moon[1]));
  const sunRa = Math.atan2(sun[1], sun[0]);
  const sunDec = Math.atan2(sun[2], Math.hypot(sun[0], sun[1]));
  const deltaRa = sunRa - ra;
  const angle = Math.atan2(Math.cos(sunDec) * Math.sin(deltaRa),
    Math.sin(sunDec) * Math.cos(dec) - Math.cos(sunDec) * Math.sin(dec) * Math.cos(deltaRa));
  return { altitudeDeg, azimuthDeg, illuminatedFraction, brightLimbAngleRad: wrap(angle / DEG) * DEG };
}
