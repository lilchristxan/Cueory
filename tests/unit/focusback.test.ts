import { describe, expect, it, vi } from 'vitest';
import { focusBack } from '../../src/islands/focusback';

/** A stand-in document: focus() only lands once `ready` is true, like a page that is still inert on the first frame. */
function fakePage(landsOnAttempt: number, startsOnModalClose = false) {
  const body = {} as HTMLElement;
  const modalClose = {} as HTMLElement;
  const doc = {
    body,
    activeElement: startsOnModalClose ? modalClose : body,
  } as unknown as { body: HTMLElement; activeElement: unknown };
  let attempts = 0;
  const el = { focus: () => { attempts += 1; if (attempts >= landsOnAttempt) doc.activeElement = el; } } as unknown as HTMLElement;
  return {
    doc: doc as unknown as Document,
    el,
    modalClose,
    attempts: () => attempts,
    other: () => { doc.activeElement = {}; },
  };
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

  it('retries while focus is still on the modal close control that was focused when it closed', () => {
    const raf = frames();
    const page = fakePage(2, true);
    focusBack(() => page.el, 6, page.doc);

    expect(raf.run()).toBe(true);
    expect(page.attempts()).toBe(1);
    expect(page.doc.activeElement).toBe(page.modalClose);
    expect(raf.pending()).toBe(1);

    expect(raf.run()).toBe(true);
    expect(page.attempts()).toBe(2);
    expect(page.doc.activeElement).toBe(page.el);
    vi.unstubAllGlobals();
  });

  it('stops when the person has moved focus to something else', () => {
    const raf = frames();
    const page = fakePage(99, true);
    focusBack(() => page.el, 6, page.doc);
    raf.run();
    page.other();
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

  it('waits until an inert ancestor clears and focuses on late WebKit frames', () => {
    const raf = frames();
    const page = fakePage(1);
    let inert = true;
    (page.el as unknown as { closest: (sel: string) => unknown }).closest = () => (inert ? {} : null);
    focusBack(() => page.el, undefined, page.doc);
    for (let i = 0; i < 8; i += 1) expect(raf.run()).toBe(true);
    expect(page.attempts()).toBe(0);
    inert = false;
    while (raf.run());
    expect(page.attempts()).toBe(1);
    expect(page.doc.activeElement).toBe(page.el);
    vi.unstubAllGlobals();
  });

  it('leaves focus where the person put it before the first frame', () => {
    const raf = frames();
    const page = fakePage(1, true);
    focusBack(() => page.el, 6, page.doc);
    page.other();
    const chosen = page.doc.activeElement;
    while (raf.run());
    expect(page.attempts()).toBe(0);
    expect(page.doc.activeElement).toBe(chosen);
    vi.unstubAllGlobals();
  });

  it('returns focus from the closing window on the first frame', () => {
    const raf = frames();
    const page = fakePage(1, true);
    focusBack(() => page.el, 6, page.doc);
    while (raf.run());
    expect(page.attempts()).toBe(1);
    expect(page.doc.activeElement).toBe(page.el);
    vi.unstubAllGlobals();
  });
});
