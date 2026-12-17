import { describe, expect, it } from 'vitest';
import { isOffScreen } from '../../src/islands/boardfocus';

const box = (top: number, bottom: number) => ({ top, bottom, width: 84, height: bottom - top });

describe('isOffScreen', () => {
  it('is false for a field inside the window, even under a fixed bar', () => {
    expect(isOffScreen(box(398, 446), 844)).toBe(false);
    expect(isOffScreen(box(800, 848), 844)).toBe(false);
  });
  it('is true for a field wholly below or above the window', () => {
    expect(isOffScreen(box(1232, 1280), 844)).toBe(true);
    expect(isOffScreen(box(844, 892), 844)).toBe(true);
    expect(isOffScreen(box(-60, 0), 844)).toBe(true);
  });
  it('ignores a control with no size (hidden)', () => {
    expect(isOffScreen({ top: 2000, bottom: 2000, width: 0, height: 0 }, 844)).toBe(false);
  });
});

describe('keepFocusOnScreen', () => {
  // Minimal stand-ins for the browser globals the listener uses (the unit tests run without a DOM).
  class FakeElement {
    top: number;
    scrolled = 0;
    constructor(top: number) { this.top = top; }
    matches() { return true; }
    getBoundingClientRect() { return { top: this.top, bottom: this.top + 48, width: 84, height: 48 }; }
    scrollIntoView() { this.scrolled += 1; }
  }
  const setup = () => {
    let handler: ((event: { target: unknown }) => void) | undefined;
    const frames: (() => void)[] = [];
    const g = globalThis as Record<string, unknown>;
    g.HTMLElement = FakeElement;
    g.window = { innerHeight: 844 };
    g.document = { activeElement: null };
    g.requestAnimationFrame = (cb: () => void) => { frames.push(cb); return frames.length; };
    g.cancelAnimationFrame = () => {};
    const root = { addEventListener: (_: string, h: typeof handler) => { handler = h; }, removeEventListener: () => {} };
    return { root, focus: (el: FakeElement) => { (g.document as { activeElement: unknown }).activeElement = el; handler?.({ target: el }); }, frames };
  };

  it('scrolls a field that is wholly off screen at focusin straight away, before any frame (WebKit focus scroll runs late)', async () => {
    const { keepFocusOnScreen } = await import('../../src/islands/boardfocus');
    const { root, focus, frames } = setup();
    keepFocusOnScreen(root as unknown as HTMLElement);
    const field = new FakeElement(1232);
    focus(field);
    expect(field.scrolled).toBe(1);
    expect(frames.length).toBe(1);
  });

  it('leaves a field that is already on screen alone, so a tapped control never jumps', async () => {
    const { keepFocusOnScreen } = await import('../../src/islands/boardfocus');
    const { root, focus, frames } = setup();
    keepFocusOnScreen(root as unknown as HTMLElement);
    const field = new FakeElement(400);
    focus(field);
    while (frames.length) frames.shift()!();
    expect(field.scrolled).toBe(0);
  });
});
