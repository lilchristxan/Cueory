import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ReactElement } from 'react';

const hooks = vi.hoisted(() => ({
  states: [] as unknown[], refs: [] as { current: unknown }[],
  stateAt: 0, refAt: 0, mounting: true,
  effects: [] as (() => void | (() => void))[],
  image: vi.fn<() => Promise<File | null>>(),
}));

// Run actual click handlers and sharing helpers. DOM focus is covered by the browser suite.
vi.mock('react', () => ({
  useState: (initial: unknown) => {
    const at = hooks.stateAt++;
    if (!(at in hooks.states)) hooks.states[at] = typeof initial === 'function' ? initial() : initial;
    return [hooks.states[at], (next: unknown) => {
      hooks.states[at] = typeof next === 'function' ? next(hooks.states[at]) : next;
    }];
  },
  useRef: (initial: unknown) => {
    const at = hooks.refAt++;
    return hooks.refs[at] ?? (hooks.refs[at] = { current: initial });
  },
  useEffect: (effect: () => void | (() => void), deps: unknown[]) => {
    if (hooks.mounting && deps.length === 0) hooks.effects.push(effect);
  },
  useLayoutEffect: () => undefined,
}));
vi.mock('../../src/islands/share', async (original) => ({
  ...await original<typeof import('../../src/islands/share')>(),
  createStoryFile: hooks.image,
}));

import GameResultsHost from '../../src/islands/GameResultsHost';
import { helloResultCard, showResultCard, takePendingResultCards, type GameResultCard } from '../../src/islands/gameresults';

const cleanups: (() => void)[] = [];
const card: GameResultCard = {
  game: 'pulse', name: 'pillo', date: 'nov 11', result: '4 / 6',
  summary: '[sample result]', stats: [], path: '/play/pillo',
};
function render() {
  hooks.stateAt = 0; hooks.refAt = 0;
  return GameResultsHost();
}
function button(node: unknown, name: string): ReactElement<{ children?: unknown; onClick: () => void; 'aria-label'?: string }> | undefined {
  if (Array.isArray(node)) {
    for (const child of node) { const found = button(child, name); if (found) return found; }
    return;
  }
  if (!node || typeof node !== 'object' || !('props' in node)) return;
  const element = node as ReactElement<{ children?: unknown; onClick: () => void; 'aria-label'?: string }>;
  const text = (child: unknown): string => {
    if (Array.isArray(child)) return child.map(text).join('');
    if (!child || typeof child !== 'object' || !('props' in child)) return typeof child === 'string' ? child : '';
    const childElement = child as ReactElement<{ children?: unknown; 'aria-hidden'?: boolean }>;
    if (childElement.props['aria-hidden']) return '';
    return text(childElement.props.children);
  };
  if (element.type === 'button' && ((element.props['aria-label'] ?? '') === name || text(element.props.children).trim() === name)) return element;
  return button(element.props.children, name);
}
function click(name: string) {
  const control = button(render(), name);
  expect(control, name).toBeDefined();
  control!.props.onClick();
}
function mount(nativeShare: ((data: ShareData) => Promise<void>) | undefined) {
  const target = Object.assign(new EventTarget(), { location: { origin: 'https://cueory.app' } });
  const copy = vi.fn(async (_text: string) => undefined);
  vi.stubGlobal('window', target);
  vi.stubGlobal('document', { activeElement: null });
  vi.stubGlobal('HTMLElement', class {});
  vi.stubGlobal('requestAnimationFrame', (callback: () => void) => { callback(); return 0; });
  vi.stubGlobal('navigator', { share: nativeShare, canShare: () => true, clipboard: { writeText: copy } });
  render(); hooks.mounting = false;
  for (const effect of hooks.effects) { const cleanup = effect(); if (cleanup) cleanups.push(cleanup); }
  showResultCard(card);
  return copy;
}
afterEach(() => {
  for (const cleanup of cleanups.splice(0).reverse()) cleanup();
  takePendingResultCards();
  hooks.states.length = 0; hooks.refs.length = 0; hooks.effects.length = 0;
  hooks.stateAt = 0; hooks.refAt = 0; hooks.mounting = true;
  hooks.image.mockReset(); vi.unstubAllGlobals();
});

describe('result-host native share activation', () => {
  it('does not return page focus from an old close frame after another result opens', () => {
    mount(undefined);
    click('close results');
    const opener = Object.assign(new HTMLElement(), { focus: vi.fn() });
    Reflect.set(document, 'activeElement', opener);
    showResultCard(card);
    const frames: (() => void)[] = [];
    vi.stubGlobal('requestAnimationFrame', (callback: () => void) => { frames.push(callback); return frames.length; });
    click('close results');
    showResultCard({ ...card, result: '1 / 6' });
    frames.shift()!();
    expect(opener.focus).not.toHaveBeenCalled();
    click('close results');
    frames.shift()!();
    expect(opener.focus).toHaveBeenCalledTimes(1);
  });

  it('does not restore page focus after the result host unmounts', () => {
    mount(undefined);
    click('close results');
    const opener = Object.assign(new HTMLElement(), { focus: vi.fn() });
    Reflect.set(document, 'activeElement', opener);
    showResultCard(card);
    const frames: (() => void)[] = [];
    vi.stubGlobal('requestAnimationFrame', (callback: () => void) => { frames.push(callback); return frames.length; });
    click('close results');
    for (const cleanup of cleanups.splice(0).reverse()) cleanup();
    frames.shift()!();
    expect(opener.focus).not.toHaveBeenCalled();
  });

  it.each([false, true])('does not update a replacement result after an old clipboard request settles (reject=%s)', async (reject) => {
    mount(undefined);
    let settle!: () => void;
    const pending = new Promise<void>((resolve, fail) => { settle = () => reject ? fail(new Error('clipboard blocked')) : resolve(); });
    vi.stubGlobal('navigator', { clipboard: { writeText: () => pending } });
    click('copy');
    showResultCard({ ...card, result: '1 / 6' });
    settle();
    await Promise.resolve(); await Promise.resolve();
    expect(hooks.states[1]).toBe('');
  });

  it('does not copy an old result after closing while native sharing is pending', async () => {
    let fail!: (error: Error) => void;
    const native = vi.fn(() => new Promise<void>((_resolve, reject) => { fail = reject; }));
    const copy = mount(native);
    hooks.image.mockResolvedValue(new File(['[sample image]'], 'result.png', { type: 'image/png' }));
    click('share');
    await Promise.resolve(); await Promise.resolve();
    click('share image');
    expect(native).toHaveBeenCalledTimes(1);
    click('close results');
    fail(new Error('native share failed'));
    await Promise.resolve(); await Promise.resolve(); await Promise.resolve();
    expect(copy).not.toHaveBeenCalled();
  });

  it('restores the original page control after an open result is replaced', () => {
    mount(undefined);
    click('close results');
    const opener = Object.assign(new HTMLElement(), { focus: vi.fn() });
    const dialogControl = Object.assign(new HTMLElement(), { focus: vi.fn() });
    Reflect.set(document, 'activeElement', opener);
    showResultCard(card);
    Reflect.set(document, 'activeElement', dialogControl);
    showResultCard({ ...card, result: '1 / 6' });
    click('close results');
    expect(opener.focus).toHaveBeenCalledTimes(1);
    expect(dialogControl.focus).not.toHaveBeenCalled();
  });

  it('captures a new page control when the dialog opens again after closing', () => {
    mount(undefined);
    click('close results');
    const first = Object.assign(new HTMLElement(), { focus: vi.fn() });
    const second = Object.assign(new HTMLElement(), { focus: vi.fn() });
    Reflect.set(document, 'activeElement', first);
    showResultCard(card);
    click('close results');
    Reflect.set(document, 'activeElement', second);
    showResultCard(card);
    click('close results');
    expect(first.focus).toHaveBeenCalledTimes(1);
    expect(second.focus).toHaveBeenCalledTimes(1);
  });

  it('prepares once, then calls native share only from a fresh second click', async () => {
    let active = true;
    const native = vi.fn(async (_data: ShareData) => { if (!active) throw new DOMException('expired activation', 'NotAllowedError'); });
    const copy = mount(native);
    let finish!: (file: File) => void;
    hooks.image.mockReturnValue(new Promise((resolve) => { finish = resolve; }));
    click('share');
    expect(native).not.toHaveBeenCalled();
    active = false;
    finish(new File(['[sample image]'], 'result.png', { type: 'image/png' }));
    await Promise.resolve(); await Promise.resolve();
    expect(native).not.toHaveBeenCalled();
    expect(copy).not.toHaveBeenCalled();
    active = true;
    click('share image');
    expect(native).toHaveBeenCalledTimes(1);
    expect(native.mock.calls[0]![0].files).toHaveLength(1);
    expect(hooks.image).toHaveBeenCalledTimes(1);
  });

  it('does not launch a hidden result after closing during image preparation', async () => {
    const native = vi.fn(async (_data: ShareData) => undefined);
    const copy = mount(native);
    let finish!: (file: File) => void;
    hooks.image.mockReturnValue(new Promise((resolve) => { finish = resolve; }));
    click('share'); click('close results');
    finish(new File(['[sample image]'], 'result.png', { type: 'image/png' }));
    await Promise.resolve(); await Promise.resolve();
    expect(render()).toBeNull();
    expect(native).not.toHaveBeenCalled();
    expect(copy).not.toHaveBeenCalled();
  });

  it('copies immediately without image preparation when native sharing is absent', async () => {
    const copy = mount(undefined);
    click('share');
    expect(copy).toHaveBeenCalledWith('pillo · nov 11 · 4 / 6 · cueory.app');
    expect(hooks.image).not.toHaveBeenCalled();
  });

  it('discards prepared work when another result replaces the visible card', async () => {
    const native = vi.fn(async (_data: ShareData) => undefined);
    const copy = mount(native);
    let finish!: (file: File) => void;
    hooks.image.mockReturnValue(new Promise((resolve) => { finish = resolve; }));
    click('share');
    showResultCard({ ...card, result: '1 / 6' });
    finish(new File(['[sample image]'], 'result.png', { type: 'image/png' }));
    await Promise.resolve(); await Promise.resolve();
    expect(button(render(), 'share image')).toBeUndefined();
    expect(button(render(), 'share')).toBeDefined();
    expect(native).not.toHaveBeenCalled();
    expect(copy).not.toHaveBeenCalled();
  });

  it('shares the hello cards prompt in the share line and the story image', async () => {
    const native = vi.fn(async (_data: ShareData) => undefined);
    mount(native);
    hooks.image.mockResolvedValue(null);
    const prompt = '[sample prompt]';
    vi.stubGlobal('navigator', { share: native, canShare: () => true, clipboard: { writeText: vi.fn(async () => undefined) } });
    showResultCard(helloResultCard({ prompt, date: 'nov 12', deck: 'small talk' }));
    click('share');
    expect(hooks.image).toHaveBeenCalledWith({ name: 'hello cards', date: 'nov 12', result: prompt });
    await Promise.resolve(); await Promise.resolve();
    expect(navigator.clipboard.writeText).toHaveBeenCalledWith('hello cards · nov 12 · [sample prompt] · cueory.app');
  });

  it('draws the story image from the detailed share result when a game has one', () => {
    mount(async () => undefined);
    hooks.image.mockReturnValue(new Promise(() => undefined));
    showResultCard({ ...card, game: 'sudoku', name: 'sudoku', result: 'solved', shareResult: '[sample level] · 4:10 · 0 mistakes' });
    click('share');
    expect(hooks.image).toHaveBeenCalledTimes(1);
    expect(hooks.image.mock.calls[0]).toEqual([{ name: 'sudoku', date: 'nov 11', result: '[sample level] · 4:10 · 0 mistakes' }]);
  });
});
