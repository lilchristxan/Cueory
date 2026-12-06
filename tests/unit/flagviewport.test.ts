import { describe, expect, it } from 'vitest';
import { fitToVisualViewport, type VisualViewportLike } from '../../src/islands/flagviewport';

function fake(height: number, offsetTop: number) {
  const listeners = new Map<string, Set<() => void>>();
  const viewport: VisualViewportLike & { height: number; offsetTop: number } = {
    height, offsetTop,
    addEventListener: (type, listener) => { (listeners.get(type) ?? listeners.set(type, new Set()).get(type)!).add(listener); },
    removeEventListener: (type, listener) => { listeners.get(type)?.delete(listener); },
  };
  const fire = (type: string) => listeners.get(type)?.forEach(listener => listener());
  const count = () => [...listeners.values()].reduce((sum, set) => sum + set.size, 0);
  return { viewport, fire, count };
}
const node = () => {
  const values = new Map<string, string>();
  return { values, element: { style: { setProperty: (k: string, v: string) => values.set(k, v), removeProperty: (k: string) => values.delete(k) } } as unknown as HTMLElement };
};

describe('fitToVisualViewport', () => {
  it('sets the height and top at once, then follows resize and scroll', () => {
    const { viewport, fire } = fake(500.4, 0);
    const { values, element } = node();
    fitToVisualViewport(element, viewport);
    expect(values.get('--flag-visible-height')).toBe('500px');
    expect(values.get('--flag-visible-top')).toBe('0px');
    viewport.height = 420; fire('resize');
    expect(values.get('--flag-visible-height')).toBe('420px');
    viewport.offsetTop = 96.6; fire('scroll');
    expect(values.get('--flag-visible-top')).toBe('97px');
  });
  it('removes both listeners on cleanup and writes nothing more', () => {
    const { viewport, fire, count } = fake(500, 10);
    const { values, element } = node();
    const stop = fitToVisualViewport(element, viewport);
    expect(count()).toBe(2);
    stop();
    expect(count()).toBe(0);
    const before = values.get('--flag-visible-height');
    viewport.height = 100; fire('resize');
    expect(values.get('--flag-visible-height')).toBe(before);
  });
  it('never writes a negative or not-a-number value', () => {
    const { viewport } = fake(Number.NaN, -20);
    const { values, element } = node();
    fitToVisualViewport(element, viewport);
    expect(values.get('--flag-visible-height')).toBe('0px');
    expect(values.get('--flag-visible-top')).toBe('0px');
  });
});
