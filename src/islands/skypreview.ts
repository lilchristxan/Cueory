// w17 — controls for the locked living-sky preview (#1545).
// The frame adapter below is a temporary reference stub, not production astronomy.
// Replace it with the w11/w12 state and w10/w13 renderer/fallback when they land.
export const INITIAL_HOUR = 7.4;
export const INITIAL_SPEED = 180;
export const PREVIEW_PLACE = { latitudeDeg: 33.4255, longitudeDeg: -111.94 };
export const WEATHER_OPTIONS = [
  ['auto', 'Full day (every kind of weather)'],
  ['clear', 'Clear all day'],
  ['cloudy', 'Cloudy'],
  ['rain', 'Rain'],
  ['storm', 'Thunderstorm'],
  ['hail', 'Hail'],
  ['snow', 'Snow'],
] as const;
export const SPEED_OPTIONS = [
  [60, '1 day in 1 min'],
  [180, '1 day in 3 min'],
  [600, '1 day in 10 min'],
] as const;
export const THEME_OPTIONS = [
  ['device', 'Follow real sky'],
  ['light', 'Light'],
  ['dark', 'Dark'],
] as const;
export type PreviewWeather = typeof WEATHER_OPTIONS[number][0];
export type PreviewSpeed = typeof SPEED_OPTIONS[number][0];
export type PreviewTheme = typeof THEME_OPTIONS[number][0];
type Place = typeof PREVIEW_PLACE;
type Weather = { cloud: number; storm: number; rain: number; snow: number; hail: number };
type Key = readonly [hour: number, cloud: number, storm?: number, rain?: number, snow?: number, hail?: number];

const keys: Record<PreviewWeather, readonly Key[]> = {
  auto: [[0,.9,.5,.8],[1.5,.8,.3,.3],[3,.2],[5,.15],[7,.32],[9,.28],[11,.42],[13,.6],[14.2,.85,.6],[14.8,1,1,1],[15.2,1,1,1,0,1],[15.6,1,1,1],[16.3,.9,.8,.6],[17,.55,.2],[18,.42],[20,.2],[21.5,.75,.1],[23,.9,.4,.3],[24,.9,.5,.8]],
  clear: [[0,0,0,0],[24,0,0,0]],
  cloudy: [[0,.6,.1,0],[24,.6,.1,0]],
  storm: [[0,1,1,1],[24,1,1,1]],
  rain: [[0,1,.5,.85],[24,1,.5,.85]],
  snow: [[0,1,.3,0,1],[24,1,.3,0,1]],
  hail: [[0,1,1,.5,0,1],[24,1,1,.5,0,1]],
};
const dayHour = (h: number) => ((h % 24) + 24) % 24;
export const sliderHour = (h: number) => Number.isFinite(h) ? Math.max(0, Math.min(24, h)) : INITIAL_HOUR;
export function advanceHour(hour: number, elapsedSeconds: number, speed: PreviewSpeed): number {
  // Match the reference's 100 ms cap after a stalled or hidden tab.
  return dayHour(hour + Math.max(0, Math.min(.1, elapsedSeconds)) * 24 / speed);
}
export function formatHour(hour: number): string {
  const total = Math.round(dayHour(hour) * 60) % 1440;
  const h = Math.floor(total / 60);
  return `${h % 12 || 12}:${String(total % 60).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
}

function referenceWeather(hour: number, preset: PreviewWeather): Weather {
  const h = sliderHour(hour);
  const k = keys[preset];
  const i = k.findIndex((row, index) => index > 0 && h <= row[0]);
  const a = k[i - 1] ?? k[k.length - 1]!;
  const b = k[i] ?? a;
  const f = (h - a[0]) / (b[0] - a[0] || 1);
  const s = f * f * (3 - 2 * f);
  const value = (j: 1 | 2 | 3 | 4 | 5) => (a[j] ?? 0) + ((b[j] ?? 0) - (a[j] ?? 0)) * s;
  return { cloud: value(1), storm: value(2), rain: value(3), snow: value(4), hail: value(5) };
}

const D = Math.PI / 180;
function referenceBody(hour: number, transit: number, declination: number, place: Place) {
  const lat = place.latitudeDeg * D;
  const ha = (hour - transit) * 15 * D;
  const dec = declination * D;
  const ca = Math.cos(lat) * Math.sin(dec) - Math.sin(lat) * Math.cos(dec) * Math.cos(ha);
  let altitudeDeg = Math.asin(Math.sin(lat) * Math.sin(dec) + Math.cos(lat) * Math.cos(dec) * Math.cos(ha)) / D;
  if (altitudeDeg > -2) altitudeDeg += 1.02 / Math.tan((altitudeDeg + 10.3 / (altitudeDeg + 5.11)) * D) / 60;
  const azimuthDeg = (Math.atan2(-Math.sin(ha) * Math.cos(dec), ca) / D + 360) % 360;
  return { altitudeDeg, azimuthDeg };
}
export function phaseLabel(hour: number, weather: Weather, altitude: number, noon = 12.37): string {
  const morning = hour < noon;
  let p = altitude < -18 ? 'Night' : altitude < -12 ? 'Astronomical twilight' :
    altitude < -6 ? 'Nautical twilight' : altitude < -.83 ? (morning ? 'Civil twilight, dawn' : 'Civil twilight, dusk') :
    altitude < 3 ? (morning ? 'Sunrise' : 'Sunset') : altitude < 10 ? (morning ? 'Morning' : 'Golden hour') :
    Math.abs(hour - noon) < 1 ? 'Solar noon' : morning ? 'Morning' : 'Afternoon';
  if (weather.hail > .3) p += ' · hail';
  else if (weather.snow > .3) p += ' · snow';
  else if (weather.storm > .8 && weather.rain > .5) p += ' · thunderstorm';
  else if (weather.rain > .05) p += ' · rain';
  else if (weather.cloud > .75) p += ' · overcast';
  return p;
}

/** Temporary local adapter matching the shared SkyState shape. No network or storage. */
export function referenceFrame(hour: number, preset: PreviewWeather, theme: PreviewTheme, place: Place = PREVIEW_PLACE) {
  const noon = 12.37 + (PREVIEW_PLACE.longitudeDeg - place.longitudeDeg) / 15;
  let h = sliderHour(hour);
  const sun = (t: number) => referenceBody(t, noon, -23.2, place);
  const real = sun(h);
  if (theme === 'light' && real.altitudeDeg <= 6) h = dayHour(noon);
  if (theme === 'dark' && real.altitudeDeg >= -6) {
    // Sunset + 90 minutes, using the reference declination until the real state module lands.
    const cosine = (Math.sin(-.833 * D) - Math.sin(place.latitudeDeg * D) * Math.sin(-23.2 * D)) /
      (Math.cos(place.latitudeDeg * D) * Math.cos(-23.2 * D));
    h = dayHour(noon + (Number.isFinite(cosine) && Math.abs(cosine) <= 1 ? Math.acos(cosine) / D / 15 + 1.5 : 12));
  }
  const weather = referenceWeather(h, preset);
  const body = sun(h);
  const moon = { ...referenceBody(h, noon + 3.74, -15, place), illuminatedFraction: .22, brightLimbAngleRad: 0 };
  const ink: 'light' | 'dark' = body.altitudeDeg < 4 || weather.storm > .6 ? 'light' : 'dark';
  return { sun: body, moon, weather, dayFraction: h / 24, ink };
}

export function validPlace(latitudeDeg: number, longitudeDeg: number): Place | undefined {
  if (!Number.isFinite(latitudeDeg) || !Number.isFinite(longitudeDeg) ||
      Math.abs(latitudeDeg) > 90 || Math.abs(longitudeDeg) > 180) return undefined;
  return { latitudeDeg, longitudeDeg };
}
