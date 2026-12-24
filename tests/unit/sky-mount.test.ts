import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { homeSkySources, initSkyBackground, mountSky, skyMountAdapters, type HomeSkyModules } from '../../src/scripts/skymount';
import * as sunModule from '../../src/scripts/sky/sun';
import * as moonModule from '../../src/scripts/sky/moon';
import * as placeModule from '../../src/scripts/sky/place';
import * as weatherModule from '../../src/scripts/sky/weather';
import * as stateModule from '../../src/scripts/sky/state';
import * as fallbackModule from '../../src/scripts/sky/fallback';
import * as inkModule from '../../src/scripts/skyink';
import type { SkyState } from '../../src/scripts/sky/types';

function fixture(reduced = false, saveData = false) {
  const motion = Object.assign(new EventTarget(), { matches: reduced });
  const connection = Object.assign(new EventTarget(), { saveData });
  const attributes = new Set<string>();
  const canvas = Object.assign(new EventTarget(), {
    hidden: false,
    setAttribute: vi.fn((name: string, _value: string) => { attributes.add(name); }),
    removeAttribute: vi.fn((name: string) => { attributes.delete(name); }),
    hasAttribute: (name: string) => attributes.has(name),
    remove: vi.fn(),
  });
  const createElement = vi.fn(() => canvas);
  const root = { ownerDocument: { createElement }, append: vi.fn() };
  const dispose = vi.fn();
  const startRenderer = vi.fn<(canvas: HTMLCanvasElement, onFallback: () => void) => (() => void) | null | undefined>(() => dispose);
  const showFallback = vi.fn();
  const mount = () => mountSky(
    root as unknown as HTMLElement,
    { startRenderer, showFallback },
    motion as unknown as MediaQueryList,
    connection,
  );
  return { motion, connection, canvas, createElement, dispose, startRenderer, showFallback, mount };
}

describe('W14 home sky mount', () => {
  it('does not create a canvas for reduced motion or Save-Data', () => {
    for (const f of [fixture(true), fixture(false, true)]) {
      const unmount = f.mount();
      expect(f.showFallback).toHaveBeenCalledOnce();
      expect(f.createElement).not.toHaveBeenCalled();
      expect(f.startRenderer).not.toHaveBeenCalled();
      unmount();
    }
  });

  it('creates a decorative canvas only when rendering is available', () => {
    const f = fixture();
    const unmount = f.mount();
    expect(f.createElement).toHaveBeenCalledWith('canvas');
    expect(f.canvas.setAttribute).toHaveBeenCalledWith('aria-hidden', 'true');
    expect(f.canvas.hasAttribute('data-sky-starting')).toBe(false);
    unmount();
    expect(f.dispose).toHaveBeenCalledOnce();
    expect(f.canvas.remove).toHaveBeenCalledOnce();
  });

  it('keeps the canvas measurable while the renderer starts, so a test frame can be timed', () => {
    const f = fixture();
    f.startRenderer.mockImplementation((canvas) => {
      // `hidden` is display: none here (the base styles), which measures 0 by 0.
      expect(canvas.hidden).toBe(false);
      expect(canvas.hasAttribute('data-sky-starting')).toBe(true);
      return f.dispose;
    });
    f.mount()();
    expect(f.startRenderer).toHaveBeenCalledOnce();
  });

  it('removes the canvas when WebGL is unavailable or initialization throws', () => {
    for (const throws of [false, true]) {
      const f = fixture();
      if (throws) f.startRenderer.mockImplementation(() => { throw new Error('WebGL unavailable'); });
      else f.startRenderer.mockReturnValue(undefined);
      const unmount = f.mount();
      expect(f.canvas.remove).toHaveBeenCalledOnce();
      expect(f.canvas.hasAttribute('data-sky-starting')).toBe(true);
      expect(f.showFallback).toHaveBeenCalledOnce();
      unmount();
    }
  });

  it('switches to the fallback on context loss without restarting the canvas', () => {
    const f = fixture();
    const unmount = f.mount();
    f.canvas.dispatchEvent(new Event('webglcontextlost'));
    expect(f.dispose).toHaveBeenCalledOnce();
    expect(f.canvas.remove).toHaveBeenCalledOnce();
    expect(f.showFallback).toHaveBeenCalledTimes(2);
    f.motion.dispatchEvent(new Event('change'));
    expect(f.startRenderer).toHaveBeenCalledOnce();
    unmount();
  });

  it('responds to changed preferences and detaches listeners when unmounted', () => {
    const f = fixture();
    const unmount = f.mount();
    f.motion.matches = true;
    f.motion.dispatchEvent(new Event('change'));
    expect(f.dispose).toHaveBeenCalledOnce();
    f.motion.matches = false;
    f.motion.dispatchEvent(new Event('change'));
    expect(f.startRenderer).toHaveBeenCalledTimes(2);
    f.connection.saveData = true;
    f.connection.dispatchEvent(new Event('change'));
    expect(f.dispose).toHaveBeenCalledTimes(2);
    unmount();
    f.connection.saveData = false;
    f.connection.dispatchEvent(new Event('change'));
    expect(f.startRenderer).toHaveBeenCalledTimes(2);
  });
});

describe('W14 typed sky integration', () => {
  it('also falls back when the renderer detects loss without a DOM event', () => {
    const f = fixture();
    const unmount = f.mount();
    const onFallback = f.startRenderer.mock.calls[0]?.[1];
    expect(onFallback).toBeTypeOf('function');
    onFallback?.();
    expect(f.dispose).toHaveBeenCalledOnce();
    expect(f.canvas.remove).toHaveBeenCalledOnce();
    f.motion.dispatchEvent(new Event('change'));
    expect(f.startRenderer).toHaveBeenCalledOnce();
    unmount();
  });

  it('can resume after the renderer reports a preference change before the mount listener', () => {
    for (const preference of ['motion', 'connection'] as const) {
      const f = fixture();
      const unmount = f.mount();
      const notify = f.startRenderer.mock.calls[0]![1];
      if (preference === 'motion') f.motion.matches = true;
      else f.connection.saveData = true;
      notify();
      expect(f.dispose).toHaveBeenCalledOnce();
      expect(f.canvas.remove).toHaveBeenCalledOnce();
      f[preference].dispatchEvent(new Event('change'));
      expect(f.startRenderer).toHaveBeenCalledOnce();
      if (preference === 'motion') f.motion.matches = false;
      else f.connection.saveData = false;
      f[preference].dispatchEvent(new Event('change'));
      expect(f.startRenderer).toHaveBeenCalledTimes(2);
      expect(f.canvas.hasAttribute('data-sky-starting')).toBe(false);
      unmount();
      expect(f.dispose).toHaveBeenCalledTimes(2);
    }
  });

  it('does not restart after a genuine context-loss event even if a preference changed first', () => {
    const f = fixture();
    const unmount = f.mount();
    f.motion.matches = true;
    f.canvas.dispatchEvent(new Event('webglcontextlost'));
    f.motion.matches = false;
    f.motion.dispatchEvent(new Event('change'));
    expect(f.startRenderer).toHaveBeenCalledOnce();
    expect(f.dispose).toHaveBeenCalledOnce();
    expect(f.canvas.remove).toHaveBeenCalledOnce();
    unmount();
  });

  it('ignores a retired renderer callback after a preference restart', () => {
    const f = fixture();
    const unmount = f.mount();
    const oldFallback = f.startRenderer.mock.calls[0]![1];
    f.motion.matches = true;
    f.motion.dispatchEvent(new Event('change'));
    f.motion.matches = false;
    f.motion.dispatchEvent(new Event('change'));
    expect(f.startRenderer).toHaveBeenCalledTimes(2);
    oldFallback();
    expect(f.dispose).toHaveBeenCalledOnce();
    expect(f.canvas.remove).toHaveBeenCalledOnce();
    expect(f.canvas.hasAttribute('data-sky-starting')).toBe(false);
    unmount();
    expect(f.dispose).toHaveBeenCalledTimes(2);
  });

  it('removes a failed startup exactly once even if the renderer reports failure synchronously', () => {
    const f = fixture();
    f.startRenderer.mockImplementation((_canvas, onFallback) => {
      onFallback();
      onFallback();
      return f.dispose;
    });
    const unmount = f.mount();
    expect(f.canvas.remove).toHaveBeenCalledOnce();
    expect(f.dispose).toHaveBeenCalledOnce();
    expect(f.canvas.hasAttribute('data-sky-starting')).toBe(true);
    expect(f.showFallback).toHaveBeenCalledTimes(2);
    unmount();
    expect(f.dispose).toHaveBeenCalledOnce();
  });

  it('does not process a duplicate notification during renderer disposal', () => {
    const f = fixture();
    const unmount = f.mount();
    const onFallback = f.startRenderer.mock.calls[0]![1];
    f.dispose.mockImplementation(() => onFallback());
    f.canvas.dispatchEvent(new Event('webglcontextlost'));
    expect(f.dispose).toHaveBeenCalledOnce();
    expect(f.canvas.remove).toHaveBeenCalledOnce();
    expect(f.showFallback).toHaveBeenCalledTimes(2);
    unmount();
  });

  it('shares a coherent state between the fallback, ink and renderer and samples once per second', () => {
    const first: SkyState = {
      sun: { altitudeDeg: 20, azimuthDeg: 180 },
      moon: { altitudeDeg: 4, azimuthDeg: 120, illuminatedFraction: 0.3, brightLimbAngleRad: 1 },
      weather: { cloud: 0.2, storm: 0, rain: 0, snow: 0, hail: 0 },
      dayFraction: 0.25,
      ink: 'dark',
    };
    const second: SkyState = { ...first, dayFraction: 0.5, ink: 'light' };
    let now = 1_000;
    const readState = vi.fn((instant: Date) => instant.getTime() < 2_000 ? first : second);
    const applyFallback = vi.fn();
    const applyInk = vi.fn();
    const createRenderer = vi.fn((_canvas: HTMLCanvasElement, _getState: () => SkyState, _options: { onFallback: () => void }) => null);
    const adapters = skyMountAdapters({ readState, applyFallback, applyInk, createRenderer }, () => now);
    const root = {} as HTMLElement;
    adapters.showFallback?.(root);
    adapters.startRenderer?.({} as HTMLCanvasElement, vi.fn());
    const getState = createRenderer.mock.calls[0]?.[1];
    if (!getState) throw new Error('Expected renderer state supplier');
    expect(getState()).toBe(first);
    expect(applyFallback).toHaveBeenLastCalledWith(root, first);
    expect(applyInk).toHaveBeenLastCalledWith(first);
    now = 1_999;
    expect(getState()).toBe(first);
    expect(readState).toHaveBeenCalledOnce();
    now = 2_000;
    expect(getState()).toBe(second);
    expect(readState).toHaveBeenCalledTimes(2);
    expect(applyFallback).toHaveBeenLastCalledWith(root, second);
    expect(applyInk).toHaveBeenLastCalledWith(second);
    // A footer theme choice or explicit fallback refresh must not wait a second.
    adapters.showFallback?.(root);
    expect(readState).toHaveBeenCalledTimes(3);
  });
});

describe('W14 real owner API wiring', () => {
  const body = { altitudeDeg: 20, azimuthDeg: 180 };
  const moon = { ...body, illuminatedFraction: 0.3, brightLimbAngleRad: 1 };
  const weather = { cloud: 0.2, storm: 0, rain: 0, snow: 0, hail: 0 };
  const place = { latitudeDeg: 33.4, longitudeDeg: -111.9 };
  const sky: SkyState = { sun: body, moon, weather, dayFraction: 0.5, ink: 'dark' };
  function fixtureModules() {
    const buildSkyState = vi.fn<HomeSkyModules['state']['buildSkyState']>(() => sky);
    const readSkyThemeChoice = vi.fn<HomeSkyModules['ink']['readSkyThemeChoice']>(() => 'device');
    const applySkyInk = vi.fn();
    const applySkyFallback = vi.fn();
    const placeForTimeZone = vi.fn(() => place);
    const fairWeather = vi.fn(() => weather);
    const modules: HomeSkyModules = {
      sun: { sunPosition: () => body, solarTimes: (instant) => ({ solarNoon: instant, sunset: null }) },
      moon: { moonPosition: () => moon },
      place: { placeForTimeZone },
      weather: { fairWeather },
      state: { buildSkyState },
      fallback: { applySkyFallback },
      renderer: { createSkyRenderer: () => null },
      ink: { readSkyThemeChoice, applySkyInk },
    };
    return { modules, buildSkyState, readSkyThemeChoice, applySkyInk, applySkyFallback, placeForTimeZone, fairWeather };
  }

  it('keeps the existing ground until every upstream module is available', () => {
    const f = fixtureModules();
    for (const key of Object.keys(f.modules) as (keyof HomeSkyModules)[]) {
      const partial = { ...f.modules };
      delete (partial as Partial<HomeSkyModules>)[key];
      expect(homeSkySources(partial, {} as HTMLElement, 'America/Phoenix')).toBeUndefined();
    }
    expect(f.placeForTimeZone).not.toHaveBeenCalled();
    expect(f.readSkyThemeChoice).not.toHaveBeenCalled();
  });

  it('passes the actual instant, representative place, fair weather and latest footer theme to W12', () => {
    const f = fixtureModules();
    const html = {} as HTMLElement;
    const background = {} as HTMLElement;
    const instant = new Date('2026-12-14T19:00:00Z');
    const sources = homeSkySources(f.modules, html, 'America/Phoenix');
    if (!sources) throw new Error('Expected complete owner API wiring');
    expect(f.placeForTimeZone).toHaveBeenCalledExactlyOnceWith('America/Phoenix');
    expect(sources.readState(instant)).toBe(sky);
    expect(f.fairWeather).toHaveBeenCalledWith(instant);
    const ephemeris = { ...f.modules.sun, ...f.modules.moon };
    expect(f.buildSkyState).toHaveBeenLastCalledWith(instant, place, weather, 'device', ephemeris, 'America/Phoenix');
    f.readSkyThemeChoice.mockReturnValue('dark');
    expect(sources.readState(instant)).toBe(sky);
    expect(f.buildSkyState).toHaveBeenLastCalledWith(instant, place, weather, 'dark', ephemeris, 'America/Phoenix');
    sources.applyFallback(background, sky);
    sources.applyInk?.(sky);
    expect(f.applySkyFallback).toHaveBeenCalledWith(background, sky);
    expect(f.applySkyInk).toHaveBeenCalledWith(html, sky);
  });

  it('distinguishes day, night and sunrise phases for still fallback when WebGL is unavailable or motion is reduced', () => {
    const attrs = new Map<string, string>();
    const html = {
      dataset: {} as Record<string, string | undefined>,
      style: { setProperty: vi.fn(), removeProperty: vi.fn() },
      getAttribute: (name: string) => attrs.get(`html:${name}`) ?? null,
      setAttribute: (name: string, value: string) => { attrs.set(`html:${name}`, value); },
      removeAttribute: (name: string) => { attrs.delete(`html:${name}`); },
    } as unknown as HTMLElement;
    const canvas = Object.assign(new EventTarget(), {
      setAttribute: vi.fn(),
      removeAttribute: vi.fn(),
      remove: vi.fn(),
    });
    const root = {
      ownerDocument: { createElement: () => canvas },
      append: vi.fn(),
      setAttribute: (name: string, value: string) => { attrs.set(`root:${name}`, value); },
    } as unknown as HTMLElement;
    const sources = homeSkySources(
      {
        sun: sunModule,
        moon: moonModule,
        place: placeModule,
        weather: weatherModule,
        state: stateModule,
        fallback: fallbackModule,
        renderer: { createSkyRenderer: () => null },
        ink: inkModule,
      },
      html,
      'America/Phoenix',
    );
    if (!sources) throw new Error('Expected real owner API wiring');

    const cases: Array<[string, string, boolean]> = [
      ['day', '2026-06-21T19:00:00Z', false],
      ['night', '2026-06-21T07:00:00Z', false],
      ['sunrise', '2026-06-21T12:25:00Z', true],
    ];
    for (const [expectedPhase, iso, reduced] of cases) {
      const motion = Object.assign(new EventTarget(), { matches: reduced });
      const unmount = mountSky(root, skyMountAdapters(sources, () => Date.parse(iso)), motion as unknown as MediaQueryList);
      expect(attrs.get('root:data-sky-fallback')).toBe(expectedPhase);
      unmount();
    }
  });
});

describe('W14 initial paint contract', () => {
  const component = readFileSync(new URL('../../src/components/SkyBackground.astro', import.meta.url), 'utf8');

  it('emits the initial sky marker at build time and uses both W13 tokens before the client mount', () => {
    const frontmatter = component.split('---')[1];
    expect(frontmatter).toContain("import '../styles/sky.css';");
    expect(component).toContain('data-sky-fallback="" data-sky-initial aria-hidden="true"');
    expect(component).toContain('--sky-initial-gradient: var(--sky-day, var(--home-ground))');
    expect(component).toContain('--sky-initial-gradient: var(--sky-night, var(--home-ground))');
    expect(component).toContain('background-image: var(--sky-initial-gradient)');
    expect(component).toContain(':is([data-sky-initial], [data-sky-active])) .scene::before');
  });

  it('releases the initial sky marker once the active sky takes over', () => {
    expect(component).toContain('body[data-living-sky] .sky-background[data-sky-active]');
    expect(component).toContain('background-image: var(--sky-weather-layer, none), var(--sky-gradient, var(--home-ground))');
  });
});

describe('W14 document lifecycle', () => {
  it('refreshes a cached page immediately and never registers duplicate mounts or timers', () => {
    const attrs = new Set<string>();
    const root = {
      hasAttribute: (name: string) => attrs.has(name),
      setAttribute: (name: string) => { attrs.add(name); },
      removeAttribute: (name: string) => { attrs.delete(name); },
      ownerDocument: { createElement: vi.fn() },
    };
    const html = new EventTarget();
    const doc = Object.assign(new EventTarget(), {
      querySelector: () => root,
      documentElement: html,
      hidden: false,
    });
    const motion = Object.assign(new EventTarget(), { matches: true });
    const win = Object.assign(new EventTarget(), {
      matchMedia: () => motion,
      setInterval: vi.fn((_refresh: () => void, _delay: number) => 42),
      clearInterval: vi.fn(),
    });
    const refresh = vi.fn();
    const startRenderer = vi.fn();
    const pageEvent = (type: string, persisted: boolean) =>
      Object.assign(new Event(type), { persisted });

    vi.stubGlobal('document', doc);
    vi.stubGlobal('window', win);
    vi.stubGlobal('navigator', {});
    try {
      const adapters = { showFallback: refresh, startRenderer };
      initSkyBackground(adapters);
      initSkyBackground(adapters);
      expect(refresh).toHaveBeenCalledOnce();
      expect(win.setInterval).toHaveBeenCalledOnce();
      expect(win.setInterval).toHaveBeenCalledWith(expect.any(Function), 60_000);
      expect(startRenderer).not.toHaveBeenCalled();
      expect(attrs.has('data-sky-active')).toBe(true);

      win.dispatchEvent(pageEvent('pagehide', true));
      expect(win.clearInterval).not.toHaveBeenCalled();
      win.dispatchEvent(pageEvent('pageshow', true));
      expect(refresh).toHaveBeenCalledTimes(2);
      win.dispatchEvent(pageEvent('pageshow', false));
      expect(refresh).toHaveBeenCalledTimes(2);

      doc.hidden = true;
      win.setInterval.mock.calls[0]![0]();
      expect(refresh).toHaveBeenCalledTimes(2);
      doc.hidden = false;
      doc.dispatchEvent(new Event('visibilitychange'));
      expect(refresh).toHaveBeenCalledTimes(3);
      html.dispatchEvent(new Event('cueory:sky-theme-change'));
      expect(refresh).toHaveBeenCalledTimes(4);

      win.dispatchEvent(pageEvent('pagehide', false));
      expect(win.clearInterval).toHaveBeenCalledExactlyOnceWith(42);
      expect(attrs.has('data-sky-active')).toBe(false);
      win.dispatchEvent(pageEvent('pageshow', true));
      doc.dispatchEvent(new Event('visibilitychange'));
      html.dispatchEvent(new Event('cueory:sky-theme-change'));
      motion.dispatchEvent(new Event('change'));
      expect(refresh).toHaveBeenCalledTimes(4);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
