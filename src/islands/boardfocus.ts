/**
 * Keeps keyboard focus on screen inside the board (math practice pages and study pages). On a phone the tools strip is
 * fixed to the bottom and the board's own box can sit far below the fold; WebKit has been seen to leave a focused answer
 * field entirely outside the window. The CSS gives every focusable field a scroll margin (math-board.css) so the browser's
 * own focus scroll clears the fixed bars, and this is the backstop: if the focused control is still wholly off screen a
 * moment after focus, it is brought into view. Nothing happens when the browser already did it.
 */

/** True when the box is wholly above or below the window (or has no size), so focus has been lost off screen. */
export function isOffScreen(rect: { top: number; bottom: number; width: number; height: number }, viewportHeight: number): boolean {
  if (rect.width <= 0 || rect.height <= 0) return false;
  return rect.top >= viewportHeight || rect.bottom <= 0;
}

/** Listens on the board root; returns the clean-up. */
export function keepFocusOnScreen(root: HTMLElement): () => void {
  let frame = 0;
  const onFocusIn = (event: FocusEvent) => {
    const target = event.target;
    if (!(target instanceof HTMLElement)) return;
    if (!target.matches(':is(input, select, textarea, button, summary, a[href], [tabindex]):not([tabindex="-1"])')) return;
    cancelAnimationFrame(frame);
    // Two frames: the browser's own focus scroll has had its turn by then.
    frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => {
        if (document.activeElement !== target) return;
        if (isOffScreen(target.getBoundingClientRect(), window.innerHeight)) target.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      });
    });
  };
  root.addEventListener('focusin', onFocusIn);
  return () => {
    cancelAnimationFrame(frame);
    root.removeEventListener('focusin', onFocusIn);
  };
}
