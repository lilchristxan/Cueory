/**
 * Places a floating element (the "/" menu, the selection bubble, a handle menu) inside a positioned container. The
 * numbers go in as custom properties through the browser's style object, which the content security policy allows.
 */
export interface Anchor {
  /** Viewport coordinates of the thing the element hangs from. */
  left: number;
  top: number;
  bottom: number;
}

export type Side = 'below' | 'above' | 'auto';

export function placeFloating(el: HTMLElement, container: HTMLElement, anchor: Anchor, side: Side = 'auto', center = false): void {
  const box = container.getBoundingClientRect();
  const width = el.offsetWidth;
  const height = el.offsetHeight;
  const gap = 6;
  const roomBelow = window.innerHeight - anchor.bottom;
  const roomAbove = anchor.top;
  const above = side === 'above' || (side === 'auto' && roomBelow < height + gap && roomAbove > roomBelow);
  let x = anchor.left - box.left - (center ? width / 2 : 0);
  x = Math.max(0, Math.min(x, Math.max(0, box.width - width)));
  const y = above ? anchor.top - box.top - height - gap : anchor.bottom - box.top + gap;
  el.style.setProperty('--nb-x', `${Math.round(x)}px`);
  el.style.setProperty('--nb-y', `${Math.round(y)}px`);
}

export function watchMedia(query: string, onChange: (matches: boolean) => void): () => void {
  const list = window.matchMedia(query);
  const handler = () => onChange(list.matches);
  list.addEventListener('change', handler);
  handler();
  return () => list.removeEventListener('change', handler);
}
