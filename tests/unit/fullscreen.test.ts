import { describe, expect, it, vi } from 'vitest';
import { bindFullscreenButton, fullscreenAvailable, fullscreenLabel, toggleFullscreen } from '../../src/scripts/fullscreen';

function fakeDoc(enabled: boolean) {
  const listeners = new Map<string, () => void>();
  const doc = {
    fullscreenEnabled: enabled,
    fullscreenElement: null as unknown,
    documentElement: { requestFullscreen: vi.fn(async () => { doc.fullscreenElement = {}; listeners.get('fullscreenchange')?.(); }) },
    exitFullscreen: vi.fn(async () => { doc.fullscreenElement = null; listeners.get('fullscreenchange')?.(); }),
    addEventListener: (name: string, fn: () => void) => listeners.set(name, fn),
    removeEventListener: (name: string) => listeners.delete(name),
  };
  return doc as unknown as Document & typeof doc;
}

describe('fullscreen', () => {
  it('names the button by state', () => {
    expect(fullscreenLabel(false)).toBe('Full screen');
    expect(fullscreenLabel(true)).toBe('Exit full screen');
  });
  it('is unavailable where the browser cannot', () => {
    expect(fullscreenAvailable(fakeDoc(false))).toBe(false);
    expect(fullscreenAvailable(fakeDoc(true))).toBe(true);
  });
  it('toggles in and out', async () => {
    const doc = fakeDoc(true);
    await toggleFullscreen(doc);
    expect(doc.documentElement.requestFullscreen).toHaveBeenCalledOnce();
    await toggleFullscreen(doc);
    expect(doc.exitFullscreen).toHaveBeenCalledOnce();
  });
  it('swallows a refusal', async () => {
    const doc = fakeDoc(true);
    doc.documentElement.requestFullscreen.mockRejectedValueOnce(new Error('no'));
    await expect(toggleFullscreen(doc)).resolves.toBeUndefined();
  });
  it('hides an unsupported button and syncs a supported one', async () => {
    const make = () => {
      const attrs = new Map<string, string>();
      let click = () => {};
      return {
        hidden: false,
        attrs,
        setAttribute: (k: string, v: string) => attrs.set(k, v),
        querySelector: () => null,
        addEventListener: (_: string, fn: () => void) => { click = fn; },
        removeEventListener: () => {},
        press: () => click(),
      };
    };
    const off = make();
    bindFullscreenButton(off as unknown as HTMLElement, fakeDoc(false));
    expect(off.hidden).toBe(true);
    const on = make();
    const doc = fakeDoc(true);
    bindFullscreenButton(on as unknown as HTMLElement, doc);
    expect(on.hidden).toBe(false);
    on.press();
    await Promise.resolve();
    expect(on.attrs.get('aria-pressed')).toBe('true');
    expect(on.attrs.get('aria-label')).toBe('Exit full screen');
    await doc.exitFullscreen();
    expect(on.attrs.get('aria-pressed')).toBe('false');
  });
});
