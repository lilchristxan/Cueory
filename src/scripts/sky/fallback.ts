import type { SkyState } from './types';

/** Still-sky phases follow the approved reference's solar-altitude boundaries. */
export type SkyFallbackPhase =
  | 'night'
  | 'astronomical'
  | 'nautical'
  | 'dawn'
  | 'sunrise'
  | 'day'
  | 'sunset'
  | 'dusk';

export function fallbackPhase(state: SkyState): SkyFallbackPhase {
  const altitude = state.sun.altitudeDeg;
  if (!Number.isFinite(altitude) || altitude < -18) return 'night';
  if (altitude < -12) return 'astronomical';
  if (altitude < -6) return 'nautical';
  // East is left in the reference's south-facing view. Azimuth also handles
  // solar noon not occurring at civil 12:00 and the southern hemisphere.
  const azimuth = ((state.sun.azimuthDeg % 360) + 360) % 360;
  const morning = azimuth === 0 || azimuth === 180 || !Number.isFinite(azimuth)
    ? state.dayFraction < 0.5
    : azimuth < 180;
  if (altitude < -0.83) return morning ? 'dawn' : 'dusk';
  if (altitude < 3) return morning ? 'sunrise' : 'sunset';
  return 'day';
}

export type SkyFallbackWeather = 'fair' | 'overcast' | 'storm';

/** Still gradients omit moving particles and bolts but retain storm darkening. */
export function fallbackWeather(state: SkyState): SkyFallbackWeather {
  const { cloud, storm, rain, snow, hail } = state.weather;
  if (storm > 0.6) return 'storm';
  if (cloud > 0.75 || storm > 0 || rain > 0 || snow > 0 || hail > 0) return 'overcast';
  return 'fair';
}

/**
 * Mount sets an empty data-sky-fallback attribute on its decorative background
 * in the HTML, then calls this with the initial state before trying WebGL.
 * Update whenever the state changes, including while the renderer is disabled.
 * Works with strict CSP: no inline style, canvas, timers or network access.
 */
export function applySkyFallback(
  element: Pick<HTMLElement, 'setAttribute'>,
  state: SkyState,
): void {
  element.setAttribute('data-sky-fallback', fallbackPhase(state));
  element.setAttribute('data-sky-weather', fallbackWeather(state));
}
