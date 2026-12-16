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
  // The approved phase labels switch from morning to afternoon at civil noon;
  // the solar-noon label itself is centered on the astronomical transit.
  const morning = hour < 12;
  let p = altitude < -18 ? 'Night' : altitude < -12 ? 'Astronomical twilight' :
    altitude < -6 ? 'Nautical twilight' : altitude < -.83 ? (morning ? 'Civil twilight, dawn' : 'Civil twilight, dusk') :
    altitude < 3 ? (morning ? 'Sunrise' : 'Sunset') : altitude < 10 ? (morning ? 'Morning' : 'Golden hour') :
    Math.abs(dayHour(hour - noon + 12) - 12) < 1 ? 'Solar noon' : morning ? 'Morning' : 'Afternoon';
  if (weather.hail > .3) p += ' · hail';
  else if (weather.snow > .3) p += ' · snow';
  else if (weather.storm > .8 && weather.rain > .5) p += ' · thunderstorm';
  else if (weather.rain > .05) p += ' · rain';
  else if (weather.cloud > .75) p += ' · overcast';
  return p;
}

/** Temporary local adapter matching the shared SkyState shape. No network or storage. */
export function referenceFrame(hour: number, preset: PreviewWeather, theme: PreviewTheme, place: Place = PREVIEW_PLACE, timeZone = PREVIEW_TIME_ZONE) {
  const noon = referenceSolarNoon(place, timeZone);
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
  const weather = referenceWeather(hour, preset);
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

/** The approved demo is December 14, 2026, initially in Tempe's civil time. */
export const PREVIEW_TIME_ZONE = 'America/Phoenix';
const PREVIEW_DAY = Date.UTC(2026, 11, 14);
const HOUR_MS = 3_600_000;

// The slider can run at 30 fps. Reuse a formatter for the current zone instead
// of constructing one on every frame. Keep only one zone, not a growing cache.
let clockFormatter: { timeZone: string; formatter: Intl.DateTimeFormat } | undefined;
function previewClockFormatter(timeZone: string): Intl.DateTimeFormat {
  if (clockFormatter?.timeZone === timeZone) return clockFormatter.formatter;
  const formatter = new Intl.DateTimeFormat('en-GB', {
    timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit',
  });
  clockFormatter = { timeZone, formatter };
  return formatter;
}

/** Convert the slider's civil hour into an absolute instant for the chosen zone. */
export function previewInstant(hour: number, timeZone = PREVIEW_TIME_ZONE): Date {
  // 24 and 0 show the same day start in the looping reference.
  const target = PREVIEW_DAY + Math.round(dayHour(sliderHour(hour)) * HOUR_MS);
  const clock = previewClockFormatter(timeZone);
  let instant = target;
  for (let i = 0; i < 3; i += 1) {
    const parts = clock.formatToParts(new Date(instant));
    const part = (key: Intl.DateTimeFormatPartTypes) => Number(parts.find(p => p.type === key)?.value);
    const local = Date.UTC(part('year'), part('month') - 1, part('day'), part('hour'), part('minute'), part('second')) +
      ((instant % 1000) + 1000) % 1000;
    if (local === target) break;
    instant += target - local;
  }
  return new Date(instant);
}

/** Civil hour of a transit, including fractional time-zone offsets and date-line crossings. */
export function civilHour(instant: Date, timeZone: string): number {
  const clock = previewClockFormatter(timeZone);
  const parts = clock.formatToParts(instant);
  const part = (key: Intl.DateTimeFormatPartTypes) => Number(parts.find(p => p.type === key)?.value);
  return part('hour') + part('minute') / 60 + (part('second') + instant.getUTCMilliseconds() / 1000) / 3600;
}

// Compute the reference transit once, even if the visitor changes zones.
const referenceTransitInstant = previewInstant(12.37, PREVIEW_TIME_ZONE).getTime();

/** Reference-only transit approximation. W1 replaces it when available. */
export function referenceSolarNoon(place: Place, timeZone: string): number {
  // Keep the exact fixture value; the approximation is only for the unmerged stub.
  if (place.longitudeDeg === PREVIEW_PLACE.longitudeDeg && timeZone === PREVIEW_TIME_ZONE) return 12.37;
  const delta = (PREVIEW_PLACE.longitudeDeg - place.longitudeDeg) / 15 * HOUR_MS;
  return civilHour(new Date(referenceTransitInstant + delta), timeZone);
}

export function previewClockLabel(requestedHour: number, dayFraction: number): string {
  const requested = formatHour(requestedHour);
  const displayed = formatHour(dayFraction * 24);
  return requested === displayed ? requested : `${requested} · sky at ${displayed}`;
}

// Exact API shapes read from W1/W2/W10/W11/W12/W13 branches. These optional
// imports are temporary until those packages have landed on staging. The stub
// keeps this branch buildable without copying any dependency-owned files.
type SkyState = ReturnType<typeof referenceFrame>;
type Body = SkyState['sun'];
type Moon = SkyState['moon'];
type Ephemeris = {
  sunPosition: (instant: Date, place: Place) => Body;
  moonPosition: (instant: Date, place: Place) => Moon;
  solarTimes: (localMidday: Date, place: Place, timeZone: string) => { solarNoon: Date; sunset: Date | null };
};
type BuildState = (instant: Date, place: Place, weather: Weather, theme: PreviewTheme,
  ephemeris: Ephemeris, timeZone?: string) => SkyState;
type CreateRenderer = (canvas: HTMLCanvasElement, getState: () => SkyState,
  options?: { onFallback?: () => void; lightningSeed?: number }) => (() => void) | null;
type ApplyFallback = (element: Pick<HTMLElement, 'setAttribute'>, state: SkyState) => void;

const suns = import.meta.glob<Pick<Ephemeris, 'sunPosition' | 'solarTimes'>>('../scripts/sky/sun.ts', { eager: true });
const moons = import.meta.glob<Pick<Ephemeris, 'moonPosition'>>('../scripts/sky/moon.ts', { eager: true });
const states = import.meta.glob<{ buildSkyState: BuildState }>('../scripts/sky/state.ts', { eager: true });
const weathers = import.meta.glob<{ previewWeather: (hour: number, preset: PreviewWeather) => Weather }>(
  '../scripts/sky/weather.ts', { eager: true });
const renderers = import.meta.glob<{ createSkyRenderer: CreateRenderer }>('../scripts/sky/renderer.ts', { eager: true });
const fallbacks = import.meta.glob<{ applySkyFallback: ApplyFallback }>('../scripts/sky/fallback.ts', { eager: true });
// W16's current branch preserves data-theme as the requested footer pin and
// selects the actual palette and contrast backplates through data-sky-ink.
const inks = import.meta.glob<{
  applySkyInk: (root: HTMLElement, state: Pick<SkyState, 'ink'>) => void;
  SKY_THEME_CHANGE_EVENT: string;
  connectSkyThemePicker: (root: HTMLElement) => () => void;
  readSkyThemeChoice: (root: HTMLElement) => PreviewTheme;
}>('../scripts/skyink.ts', { eager: true });
export const previewInk = inks['../scripts/skyink.ts'];
const sunModule = suns['../scripts/sky/sun.ts'];
const moonModule = moons['../scripts/sky/moon.ts'];
const stateModule = states['../scripts/sky/state.ts'];
const weatherModule = weathers['../scripts/sky/weather.ts'];
export const previewRenderer = renderers['../scripts/sky/renderer.ts']?.createSkyRenderer;
export const previewFallback = fallbacks['../scripts/sky/fallback.ts']?.applySkyFallback;
export const previewDependenciesReady = Boolean(sunModule && moonModule && stateModule && weatherModule &&
  typeof previewRenderer === 'function' && typeof previewFallback === 'function' &&
  typeof previewInk?.connectSkyThemePicker === 'function');

/** W1 transit for the selected preview date and location; independent of the slider. */
export function previewSolarNoon(place: Place = PREVIEW_PLACE, timeZone = PREVIEW_TIME_ZONE,
  solarTimes = sunModule?.solarTimes): number {
  if (!solarTimes) return referenceSolarNoon(place, timeZone);
  return civilHour(solarTimes(previewInstant(12, timeZone), place, timeZone).solarNoon, timeZone);
}

export function previewFrame(hour: number, preset: PreviewWeather, theme: PreviewTheme,
  place: Place = PREVIEW_PLACE, timeZone = PREVIEW_TIME_ZONE): SkyState {
  if (!sunModule || !moonModule || !stateModule || !weatherModule) return referenceFrame(hour, preset, theme, place, timeZone);
  return stateModule.buildSkyState(previewInstant(hour, timeZone), place, weatherModule.previewWeather(hour, preset),
    theme, { ...sunModule, ...moonModule }, timeZone);
}

/** Bind the preview's local theme to W16's page-specific footer bridge.
 * Subscribe before connecting and always release both listeners on teardown. */
export function connectPreviewTheme(root: HTMLElement, onChoice: (choice: PreviewTheme) => void,
  bridge?: Pick<NonNullable<typeof previewInk>, 'SKY_THEME_CHANGE_EVENT' | 'connectSkyThemePicker'> &
  Partial<Pick<NonNullable<typeof previewInk>, 'readSkyThemeChoice'>>): () => void {
  if (!bridge) return () => {};
  const onTheme = (event: Event) => {
    const choice = (event as CustomEvent<unknown>).detail;
    if (choice === 'light' || choice === 'dark' || choice === 'device') onChoice(choice);
  };
  root.addEventListener(bridge.SKY_THEME_CHANGE_EVENT, onTheme);
  // connectSkyThemePicker only publishes later changes, so start from the saved pin.
  // Read before connecting so any choice a bridge emits on connect still wins.
  const saved = bridge.readSkyThemeChoice?.(root);
  if (saved === 'light' || saved === 'dark' || saved === 'device') onChoice(saved);
  let disconnect: (() => void) | undefined;
  try {
    disconnect = bridge.connectSkyThemePicker?.(root);
  } catch (error) {
    root.removeEventListener(bridge.SKY_THEME_CHANGE_EVENT, onTheme);
    throw error;
  }
  let active = true;
  return () => {
    if (!active) return;
    active = false;
    root.removeEventListener(bridge.SKY_THEME_CHANGE_EVENT, onTheme);
    disconnect?.();
  };
}

/** Own exactly one preview canvas and its renderer, even during synchronous startup.
 * Detached instances and delayed callbacks cannot stop a replacement canvas. */
export function createPreviewCanvasLifecycle<C extends EventTarget & { remove(): void }>(
  create: () => C,
  attach: (canvas: C) => void,
  start: (canvas: C, onFallback: () => void) => (() => void) | null,
  onRunning: (running: boolean) => void = () => {},
) {
  type Instance = { canvas: C; lost: EventListener; cleanup?: () => void };
  let active: Instance | undefined;
  let contextLost = false;
  let closed = false;

  function stop(instance = active) {
    if (!instance || active !== instance) return;
    active = undefined;
    instance.canvas.removeEventListener('webglcontextlost', instance.lost);
    try { instance.cleanup?.(); } finally {
      instance.canvas.remove();
      if (instance.cleanup) onRunning(false);
    }
  }

  function sync(still: boolean) {
    if (closed || still || contextLost) {
      stop();
      return;
    }
    if (active) return;
    const canvas = create();
    const instance: Instance = {
      canvas,
      lost: () => {
        if (active !== instance) return;
        contextLost = true;
        stop(instance);
      },
    };
    active = instance;
    try {
      canvas.addEventListener('webglcontextlost', instance.lost);
      // W10 measures its canvas synchronously at startup.
      attach(canvas);
      if (active !== instance) return;
      const cleanup = start(canvas, () => stop(instance));
      if (active !== instance) cleanup?.();
      else if (cleanup) {
        instance.cleanup = cleanup;
        onRunning(true);
      }
      else stop(instance);
    } catch {
      stop(instance);
    }
  }

  return {
    sync,
    dispose() {
      closed = true;
      stop();
    },
  };
}

/** A preview click may request exact coordinates; cancellation discards late callbacks. */
export type PreviewLocationResult =
  | { status: 'on'; place: Place }
  | { status: 'denied' | 'unavailable' };
export type PreviewGeolocation = {
  getCurrentPosition(
    success: (position: { coords: { latitude: number; longitude: number } }) => void,
    failure: (error: { code: number }) => void,
    options: { timeout: number; maximumAge: number },
  ): void;
};
export function requestPreviewPlace(
  source: PreviewGeolocation | undefined,
  onResult: (result: PreviewLocationResult) => void,
): () => void {
  let active = true;
  const finish = (result: PreviewLocationResult) => {
    if (!active) return;
    active = false;
    onResult(result);
  };
  if (!source) finish({ status: 'unavailable' });
  else {
    try {
      source.getCurrentPosition(({ coords }) => {
        const place = validPlace(coords.latitude, coords.longitude);
        finish(place ? { status: 'on', place } : { status: 'unavailable' });
      }, error => finish({ status: error.code === 1 ? 'denied' : 'unavailable' }),
      { timeout: 10000, maximumAge: 0 });
    } catch {
      finish({ status: 'unavailable' });
    }
  }
  return () => { active = false; };
}
