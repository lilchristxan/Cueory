import type { Weather } from './types';

export type WeatherPreset = 'auto' | 'clear' | 'cloudy' | 'rain' | 'storm' | 'hail' | 'snow';
type Keyframe = readonly [hour: number, cloud: number, storm?: number, rain?: number, snow?: number, hail?: number];

// Issue #1545 approved rendering, in shader order CL, ST, RN, SN, HL.
// Omitted channels are zero. Keep the 0 and 24 hour endpoints equal.
const presets: Record<WeatherPreset, readonly Keyframe[]> = {
  auto: [
    [0, .9, .5, .8], [1.5, .8, .3, .3], [3, .2], [5, .15], [7, .32],
    [9, .28], [11, .42], [13, .6], [14.2, .85, .6], [14.8, 1, 1, 1],
    [15.2, 1, 1, 1, 0, 1], [15.6, 1, 1, 1], [16.3, .9, .8, .6],
    [17, .55, .2], [18, .42], [20, .2], [21.5, .75, .1],
    [23, .9, .4, .3], [24, .9, .5, .8],
  ],
  clear: [[0, 0, 0, 0], [24, 0, 0, 0]],
  cloudy: [[0, .6, .1, 0], [24, .6, .1, 0]],
  rain: [[0, 1, .5, .85], [24, 1, .5, .85]],
  storm: [[0, 1, 1, 1], [24, 1, 1, 1]],
  hail: [[0, 1, 1, .5, 0, 1], [24, 1, 1, .5, 0, 1]],
  snow: [[0, 1, .3, 0, 1], [24, 1, .3, 0, 1]],
};

// Smoothstep is the exact reference easing, not linear interpolation.
function interpolate(keys: readonly Keyframe[], hour: number): Weather {
  const h = Math.min(24, Math.max(0, hour));
  for (let i = 1; i < keys.length; i++) {
    const a = keys[i - 1], b = keys[i];
    if (h <= b[0]) {
      const f = (h - a[0]) / (b[0] - a[0]);
      const s = f * f * (3 - 2 * f);
      const channel = (j: 1 | 2 | 3 | 4 | 5) => (a[j] ?? 0) + ((b[j] ?? 0) - (a[j] ?? 0)) * s;
      return { cloud: channel(1), storm: channel(2), rain: channel(3), snow: channel(4), hail: channel(5) };
    }
  }
  const [, cloud, storm = 0, rain = 0, snow = 0, hail = 0] = keys[keys.length - 1];
  return { cloud, storm, rain, snow, hail };
}

/** Preview slider hour in [0, 24]; 'auto' is the approved full-day sequence. */
export function previewWeather(hour: number, preset: WeatherPreset = 'auto'): Weather {
  return interpolate(presets[preset], hour);
}

// The production schedule was not specified numerically in the reference.
// Use a date-and-slot integer hash for light cloud (12–42%), never precipitation.
// Each slot has a fixed value; the last slot shares the following date's first
// value so midnight does not cause an abrupt change. No random or stored state.
function lightCloud(day: number, slot: number): number {
  let hash = Math.imul(day ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(slot + 1, 0xc2b2ae35);
  hash = Math.imul(hash ^ (hash >>> 16), 0x7feb352d);
  hash = Math.imul(hash ^ (hash >>> 15), 0x846ca68b);
  return .12 + .30 * ((hash ^ (hash >>> 16)) >>> 0) / 0xffffffff;
}

/** Fair weather when location is off or live weather is unavailable (local civil time). */
export function fairWeather(date: Date): Weather {
  // Derive the seed from calendar fields, rather than elapsed local milliseconds,
  // so a daylight-saving transition cannot shift the daily seed.
  const day = Math.floor(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86_400_000);
  const hour = date.getHours() + date.getMinutes() / 60 + date.getSeconds() / 3600 + date.getMilliseconds() / 3_600_000;
  return interpolate([
    [0, lightCloud(day, 0)], [6, lightCloud(day, 1)], [12, lightCloud(day, 2)],
    [18, lightCloud(day, 3)], [24, lightCloud(day + 1, 0)],
  ], hour);
}
