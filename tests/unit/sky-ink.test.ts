import { describe, expect, it, vi } from 'vitest';
import { applySkyInk, connectSkyThemePicker, publishSkyThemeChoice, readSkyThemeChoice, SKY_THEME_CHANGE_EVENT } from '../../src/scripts/skyink';
import type { ThemeChoice } from '../../src/scripts/theme';

function root(theme?: string) {
  return Object.assign(new EventTarget(), { dataset: { theme } as DOMStringMap });
}

describe('home sky ink (W16)', () => {
  it('uses Evening for light ink and Daytime for dark ink', () => {
    const home = root();
    applySkyInk(home, { ink: 'light' });
    expect(home.dataset.skyInk).toBe('light');
    expect(home.dataset.theme).toBeUndefined();
    applySkyInk(home, { ink: 'dark' });
    expect(home.dataset.skyInk).toBe('dark');
    expect(home.dataset.theme).toBeUndefined();
    expect(readSkyThemeChoice(home)).toBe('device');
  });

  it.each(['light', 'dark'] as const)('preserves the saved %s pin across ink changes', (choice) => {
    const home = root(choice);
    applySkyInk(home, { ink: 'light' });
    applySkyInk(home, { ink: 'dark' });
    expect(readSkyThemeChoice(home)).toBe(choice);
    expect(home.dataset.theme).toBe(choice);
  });

  it('notifies the clock of a footer pick without changing the current ink', () => {
    const home = root('light');
    applySkyInk(home, { ink: 'dark' });
    const choices: ThemeChoice[] = [];
    home.addEventListener(SKY_THEME_CHANGE_EVENT, (event) => {
      choices.push((event as CustomEvent<ThemeChoice>).detail);
    });
    publishSkyThemeChoice(home, 'dark');
    expect(readSkyThemeChoice(home)).toBe('dark');
    expect(home.dataset.theme).toBe('dark');
    expect(home.dataset.skyInk).toBe('dark');
    publishSkyThemeChoice(home, 'device');
    expect(readSkyThemeChoice(home)).toBe('device');
    expect(choices).toEqual(['dark', 'device']);
    applySkyInk(home, { ink: 'light' });
    expect(home.dataset.theme).toBeUndefined();
    expect(home.dataset.skyInk).toBe('light');
    expect(readSkyThemeChoice(home)).toBe('device');
  });

  it('keeps the existing footer behavior on non-sky pages and before mount', () => {
    const page = root();
    publishSkyThemeChoice(page, 'dark');
    expect(page.dataset.theme).toBe('dark');
    expect(page.dataset.skyInk).toBeUndefined();
    publishSkyThemeChoice(page, 'device');
    expect(page.dataset.theme).toBeUndefined();
    expect(page.dataset.skyInk).toBeUndefined();
    applySkyInk(page, { ink: 'light' });
    expect(readSkyThemeChoice(page)).toBe('device');
  });

  it('flushes both matched palettes with interpolation disabled, then restores interactions', () => {
    const home = root('light');
    const flushes: Array<{ ink: string | undefined; guarded: boolean }> = [];
    const meta = { content: '' };
    const doc = {
      documentElement: {
        get offsetHeight() {
          flushes.push({ ink: home.dataset.skyInk, guarded: home.dataset.skyInkSwap !== undefined });
          return 100;
        },
      },
      defaultView: {
        getComputedStyle: () => ({
          getPropertyValue: () => home.dataset.skyInk === 'light' ? '#1c1917' : '#f9f5ef',
        }),
      },
      querySelectorAll: () => [meta],
    } as unknown as Document;
    Object.assign(home, { ownerDocument: doc });
    applySkyInk(home, { ink: 'dark' });
    flushes.length = 0;
    applySkyInk(home, { ink: 'light' });
    expect(flushes).toEqual([
      { ink: 'dark', guarded: true },
      { ink: 'light', guarded: true },
    ]);
    expect(home.dataset.skyInkSwap).toBeUndefined();
    expect(home.dataset.theme).toBe('light');
    expect(meta.content).toBe('#1c1917');
  });

  it('ignores repeated ink updates', () => {
    const home = root();
    applySkyInk(home, { ink: 'light' });
    const before = { ...home.dataset };
    applySkyInk(home, { ink: 'light' });
    expect(home.dataset).toEqual(before);
  });

  it('disposes the home/preview bridge listeners and permits a fresh connection', () => {
    const home = root();
    const doc = new EventTarget();
    const element = Object.assign(home, { ownerDocument: doc }) as unknown as HTMLElement;
    const addRoot = vi.spyOn(home, 'addEventListener');
    const removeRoot = vi.spyOn(home, 'removeEventListener');
    const addDoc = vi.spyOn(doc, 'addEventListener');
    const removeDoc = vi.spyOn(doc, 'removeEventListener');
    const dispose = connectSkyThemePicker(element);
    expect(addRoot).toHaveBeenCalledWith('change', expect.any(Function));
    expect(addDoc).toHaveBeenCalledWith('DOMContentLoaded', expect.any(Function), { once: true });
    dispose();
    dispose();
    expect(removeRoot).toHaveBeenCalledWith('change', addRoot.mock.calls[0]![1]);
    expect(removeDoc).toHaveBeenCalledWith('DOMContentLoaded', addDoc.mock.calls[0]![1]);
    const disposeAgain = connectSkyThemePicker(element);
    expect(addRoot).toHaveBeenCalledTimes(2);
    expect(addRoot.mock.calls[1]![1]).not.toBe(addRoot.mock.calls[0]![1]);
    disposeAgain();
  });
});
