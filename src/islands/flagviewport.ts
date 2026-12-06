/** What a phone's on-screen keyboard leaves visible, for the flag dialog (pure apart from the style writes). */

export interface VisualViewportLike {
  height: number;
  offsetTop: number;
  addEventListener(type: 'resize' | 'scroll', listener: () => void): void;
  removeEventListener(type: 'resize' | 'scroll', listener: () => void): void;
}

/** Whole pixels, never negative or not-a-number. */
const px = (value: number) => (Number.isFinite(value) ? Math.max(0, Math.round(value)) : 0);

/**
 * Keeps `node` inside the visible area: its height follows the visual viewport (--flag-visible-height) and it moves down
 * by the viewport's offsetTop (--flag-visible-top) when the keyboard pans the page. Listens to resize and scroll, and
 * returns the function that removes both listeners and the two values.
 */
export function fitToVisualViewport(node: HTMLElement, viewport: VisualViewportLike): () => void {
  const fit = () => {
    node.style.setProperty('--flag-visible-height', `${px(viewport.height)}px`);
    node.style.setProperty('--flag-visible-top', `${px(viewport.offsetTop)}px`);
  };
  fit();
  viewport.addEventListener('resize', fit);
  viewport.addEventListener('scroll', fit);
  return () => {
    viewport.removeEventListener('resize', fit);
    viewport.removeEventListener('scroll', fit);
    node.style.removeProperty('--flag-visible-height');
    node.style.removeProperty('--flag-visible-top');
  };
}
