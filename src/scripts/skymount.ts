import type { Body, Moon, Place, SkyState, Weather } from './sky/types';
import type { ThemeChoice } from './theme';

/**
 * W14: the home-only canvas lifecycle. The renderer owns the frame loop, DPR
 * and uniforms. The mount owns the element and accessibility preferences.
 */
export interface SkyMountAdapters {
  /** Keep the still background current, including while the canvas is visible. */
  showFallback?: (root: HTMLElement) => void;
  /** Return a disposer on success, or null/undefined when WebGL cannot start. */
  startRenderer?: (canvas: HTMLCanvasElement, onFallback: () => void) => (() => void) | null | undefined;
}

/** Typed integration seam for the W10/W12/W13 APIs and W16 ink. */
export interface SkyMountSources {
  readState: (instant: Date) => SkyState;
  applyFallback: (root: HTMLElement, state: SkyState) => void;
  applyInk?: (state: SkyState) => void;
  createRenderer: (
    canvas: HTMLCanvasElement,
    getState: () => SkyState,
    options: { onFallback: () => void },
  ) => (() => void) | null;
}

/**
 * One state supplies the canvas, the fallback and ink. Astronomy is sampled
 * at most once per second in the animation loop (less than a pixel of solar
 * motion between samples); a preference or explicit refresh bypasses the cache.
 */
export function skyMountAdapters(sources: SkyMountSources, clock = Date.now): SkyMountAdapters {
  let root: HTMLElement | undefined;
  let lastSecond: number | undefined;
  let state: SkyState | undefined;

  function read(force = false): SkyState {
    const now = clock();
    const second = Math.floor(now / 1000);
    if (!state || force || lastSecond !== second) {
      state = sources.readState(new Date(now));
      lastSecond = second;
      if (root) sources.applyFallback(root, state);
      sources.applyInk?.(state);
    }
    return state;
  }

  return {
    showFallback(element) {
      root = element;
      read(true);
    },
    startRenderer(canvas, onFallback) {
      return sources.createRenderer(canvas, () => read(), { onFallback });
    },
  };
}

/** The published W1/W2/W3/W10/W11/W12/W13/W16 APIs, not new sky types. */
export interface HomeSkyModules {
  sun: { sunPosition: (instant: Date, place: Place) => Body; solarTimes: (instant: Date, place: Place) => { solarNoon: Date; sunset: Date | null } };
  moon: { moonPosition: (instant: Date, place: Place) => Moon };
  place: { placeForTimeZone: (timeZone?: string) => Place };
  weather: { fairWeather: (instant: Date) => Weather };
  state: { buildSkyState: (
    instant: Date, place: Place, weather: Weather, theme: ThemeChoice,
    ephemeris: HomeSkyModules['sun'] & HomeSkyModules['moon'], timeZone?: string,
  ) => SkyState };
  fallback: { applySkyFallback: (element: HTMLElement, state: SkyState) => void };
  renderer: { createSkyRenderer: SkyMountSources['createRenderer'] };
  ink: { readSkyThemeChoice: (root: HTMLElement) => ThemeChoice; applySkyInk: (root: HTMLElement, state: SkyState) => void };
}

/**
 * Until the dependencies land, keep the original ground rather than invent
 * solar calculations or activate a partly integrated sky. No location
 * permission, weather fetch, or personal storage is performed here.
 */
export function homeSkySources(modules: Partial<HomeSkyModules>, root: HTMLElement, timeZone: string): SkyMountSources | undefined {
  const { sun, moon, place, weather, state, fallback, renderer, ink } = modules;
  if (!sun || !moon || !place || !weather || !state || !fallback || !renderer || !ink) return undefined;
  const representative = place.placeForTimeZone(timeZone);
  const ephemeris = { sunPosition: sun.sunPosition, solarTimes: sun.solarTimes, moonPosition: moon.moonPosition };
  return {
    readState: (instant) => state.buildSkyState(
      instant, representative, weather.fairWeather(instant), ink.readSkyThemeChoice(root), ephemeris, timeZone,
    ),
    applyFallback: fallback.applySkyFallback,
    applyInk: (sky) => ink.applySkyInk(root, sky),
    createRenderer: renderer.createSkyRenderer,
  };
}

type Connection = EventTarget & { readonly saveData?: boolean };

export function mountSky(
  root: HTMLElement,
  adapters: SkyMountAdapters,
  motion: MediaQueryList,
  connection?: Connection,
): () => void {
  let canvas: HTMLCanvasElement | undefined;
  let disposeRenderer: (() => void) | undefined;
  let contextLost = false;

  function stop() {
    const old = canvas;
    canvas = undefined;
    old?.removeEventListener('webglcontextlost', loseContext);
    try {
      disposeRenderer?.();
    } finally {
      disposeRenderer = undefined;
      old?.remove();
    }
  }

  function loseContext() {
    contextLost = true;
    stop();
    adapters.showFallback?.(root);
  }

  function sync() {
    adapters.showFallback?.(root);
    if (motion.matches || connection?.saveData || contextLost || !adapters.startRenderer) {
      stop();
      return;
    }
    if (canvas) return;
    const candidate = root.ownerDocument.createElement('canvas');
    candidate.setAttribute('aria-hidden', 'true');
    candidate.hidden = true;
    candidate.addEventListener('webglcontextlost', loseContext);
    canvas = candidate;
    root.append(candidate);
    try {
      const dispose = adapters.startRenderer(candidate, loseContext);
      if (!dispose || contextLost) {
        dispose?.();
        stop();
        return;
      }
      disposeRenderer = dispose;
      candidate.hidden = false;
    } catch {
      // A missing context or failed shader must never hide the still sky.
      stop();
    }
  }

  motion.addEventListener('change', sync);
  connection?.addEventListener('change', sync);
  sync();

  return () => {
    motion.removeEventListener('change', sync);
    connection?.removeEventListener('change', sync);
    stop();
  };
}

export function initSkyBackground(adapters: SkyMountAdapters = {}): void {
  const root = document.querySelector<HTMLElement>('[data-sky-background]');
  if (!root || !adapters.showFallback) return;
  const connection = (navigator as Navigator & { connection?: Connection }).connection;
  const dispose = mountSky(root, adapters, window.matchMedia('(prefers-reduced-motion: reduce)'), connection);
  root.setAttribute('data-sky-active', '');
  // The still sky changes in discrete one-minute steps, never by animation.
  // Refresh immediately on return to the page or a footer theme choice.
  const refresh = () => adapters.showFallback?.(root);
  const visibleRefresh = () => {
    if (!document.hidden) refresh();
  };
  const timer = adapters.showFallback ? window.setInterval(visibleRefresh, 60_000) : undefined;
  document.addEventListener('visibilitychange', visibleRefresh);
  document.documentElement.addEventListener('cueory:sky-theme-change', refresh);

  function cleanup(event: PageTransitionEvent) {
    // A page restored from the back/forward cache still owns its mount.
    if (event.persisted) return;
    window.clearInterval(timer);
    document.removeEventListener('visibilitychange', visibleRefresh);
    document.documentElement.removeEventListener('cueory:sky-theme-change', refresh);
    window.removeEventListener('pagehide', cleanup);
    dispose();
  }

  window.addEventListener('pagehide', cleanup);
}
