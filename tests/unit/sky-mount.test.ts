import { describe, expect, it, vi } from 'vitest';
import { mountSky, skyMountAdapters } from '../../src/scripts/skymount';
import type { SkyState } from '../../src/scripts/sky/types';

function fixture(reduced = false, saveData = false) {
  const motion = Object.assign(new EventTarget(), { matches: reduced });
  const connection = Object.assign(new EventTarget(), { saveData });
  const canvas = Object.assign(new EventTarget(), {
    hidden: false,
    setAttribute: vi.fn(),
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
    expect(f.canvas.hidden).toBe(false);
    unmount();
    expect(f.dispose).toHaveBeenCalledOnce();
    expect(f.canvas.remove).toHaveBeenCalledOnce();
  });

  it('removes the canvas when WebGL is unavailable or initialization throws', () => {
    for (const throws of [false, true]) {
      const f = fixture();
      if (throws) f.startRenderer.mockImplementation(() => { throw new Error('WebGL unavailable'); });
      else f.startRenderer.mockReturnValue(undefined);
      const unmount = f.mount();
      expect(f.canvas.remove).toHaveBeenCalledOnce();
      expect(f.canvas.hidden).toBe(true);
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
