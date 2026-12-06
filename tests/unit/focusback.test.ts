import { describe, expect, it, vi } from 'vitest';
import { focusBack } from '../../src/islands/focusback';

/** A stand-in document: focus() only lands once `ready` is true, like a page that is still inert on the first frame. */
function fakePage(landsOnAttempt: number) {
  const body = {} as HTMLElement;
  const doc = { body, activeElement: body } as unknown as { body: HTMLElement; activeElement: unknown };
  let attempts = 0;
  const el = { focus: () => { attempts += 1; if (attempts >= landsOnAttempt) doc.activeElement = el; } } as unknown as HTMLElement;
  return { doc: doc as unknown as Document, el, attempts: () => attempts, other: () => { doc.activeElement = {}; } };
}

function frames() {
  const queue: Array<() => void> = [];
  vi.stubGlobal('requestAnimationFrame', (fn: () => void) => { queue.push(fn); return queue.length; });
  return { run: () => { const fn = queue.shift(); fn?.(); return fn !== undefined; }, pending: () => queue.length };
}

describe('focusBack', () => {
  it('asks again on later frames until the focus lands', () => {
    const raf = frames();
    const page = fakePage(3);
    focusBack(() => page.el, 6, page.doc);
    while (raf.run());
    expect(page.attempts()).toBe(3);
    vi.unstubAllGlobals();
  });

  it('stops when the person has moved focus to something else', () => {
    const raf = frames();
    const page = fakePage(99);
    focusBack(() => page.el, 6, page.doc);
    raf.run();
    page.other();
    while (raf.run());
    expect(page.attempts()).toBe(1);
    vi.unstubAllGlobals();
  });

  it('does not take focus moved before the first frame', () => {
    const raf = frames();
    const page = fakePage(1);
    focusBack(() => page.el, 6, page.doc);
    page.other();
    const other = page.doc.activeElement;
    while (raf.run());
    expect(page.attempts()).toBe(0);
    expect(page.doc.activeElement).toBe(other);
    vi.unstubAllGlobals();
  });

  it('still restores focus from the closing dialog when focus has not moved', () => {
    const raf = frames();
    const page = fakePage(1);
    page.other();
    focusBack(() => page.el, 6, page.doc);
    while (raf.run());
    expect(page.attempts()).toBe(1);
    expect(page.doc.activeElement).toBe(page.el);
    vi.unstubAllGlobals();
  });

  it('does not refocus a target that already has focus before the first frame', () => {
    const raf = frames();
    const page = fakePage(1);
    focusBack(() => page.el, 6, page.doc);
    page.el.focus();
    while (raf.run());
    expect(page.attempts()).toBe(1);
    vi.unstubAllGlobals();
  });

  it('gives up after the frames it was given', () => {
    const raf = frames();
    const page = fakePage(99);
    focusBack(() => page.el, 2, page.doc);
    while (raf.run());
    expect(page.attempts()).toBe(3);
    vi.unstubAllGlobals();
  });

  it('does nothing when the control is gone', () => {
    const raf = frames();
    focusBack(() => null, 6, fakePage(1).doc);
    expect(() => { while (raf.run()); }).not.toThrow();
    vi.unstubAllGlobals();
  });
});
