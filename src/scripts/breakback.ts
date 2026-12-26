/**
 * Back on /breaks. Students often land here by tapping the glove pop-up by mistake, so Back returns to the page they
 * came from. With no earlier page on this site it follows the link's own href ("/"). Pure logic first so it can be
 * unit tested; the browser wiring is at the bottom.
 */
export const EDGE_PX = 24;
export const SWIPE_MIN_PX = 64;
export const SWIPE_MAX_SLOPE = 0.5; // vertical travel may be at most half the horizontal travel

export interface BackContext { historyLength: number; referrer: string; origin: string }

/** True when there is an earlier page of this same site to go back to. */
export function canGoBack({ historyLength, referrer, origin }: BackContext): boolean {
  return historyLength > 1 && origin !== '' && (referrer === origin || referrer.startsWith(origin + '/'));
}

/** True for a touch that began at the left edge and moved mostly sideways, to the right, far enough. */
export function isEdgeSwipeBack(start: { x: number; y: number }, end: { x: number; y: number }): boolean {
  const dx = end.x - start.x;
  const dy = Math.abs(end.y - start.y);
  return start.x >= 0 && start.x <= EDGE_PX && dx > SWIPE_MIN_PX && dy <= dx * SWIPE_MAX_SLOPE;
}

export function initBreakBack(doc: Document = document, win: Window = window): void {
  const context = (): BackContext => ({ historyLength: win.history.length, referrer: doc.referrer, origin: win.location.origin });
  const goBack = (): boolean => {
    if (!canGoBack(context())) return false;
    win.history.back();
    return true;
  };
  doc.addEventListener('click', event => {
    if (!(event.target instanceof Element) || !event.target.closest('.brk-back')) return;
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    if (goBack()) event.preventDefault();
  });
  // Browsers with a native edge swipe handle it themselves; this covers installed/standalone windows without one.
  // Passive listeners only: nothing here ever cancels a touch.
  let start: { x: number; y: number } | null = null;
  doc.addEventListener('touchstart', event => {
    const t = event.touches[0];
    start = event.touches.length === 1 && t && t.clientX <= EDGE_PX ? { x: t.clientX, y: t.clientY } : null;
  }, { passive: true });
  doc.addEventListener('touchend', event => {
    const t = event.changedTouches[0];
    const from = start;
    start = null;
    if (from && t && isEdgeSwipeBack(from, { x: t.clientX, y: t.clientY })) goBack();
  }, { passive: true });
  doc.addEventListener('touchcancel', () => { start = null; }, { passive: true });
}
