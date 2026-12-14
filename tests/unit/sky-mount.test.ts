import { describe, expect, it, vi } from 'vitest';
import { mountSky } from '../../src/scripts/skymount';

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
  const startRenderer = vi.fn<() => (() => void) | undefined>(() => dispose);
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
