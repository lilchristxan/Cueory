/**
 * Keeps the browser's left/right edge swipe (back/forward) from starting while writing on the board.
 * iOS Safari only lets a page stop that swipe by cancelling a non-passive touchstart that begins at the screen edge,
 * so this listens on the board only, and cancels only touches that start inside the edge zone and not on a control.
 * It cannot promise to stop every system gesture on iOS (the OS may still take a swipe that starts at the very edge).
 */
const CONTROLS = 'button, a, input, select, textarea, summary, label, [role="button"]';

export function edgeZoneWidth(root: HTMLElement): number {
  const probe = document.createElement('span');
  probe.style.position = 'absolute';
  probe.style.width = 'var(--mb-edge-zone)';
  probe.style.visibility = 'hidden';
  root.appendChild(probe);
  const w = probe.getBoundingClientRect().width;
  probe.remove();
  return w || 24;
}

/** True when this touch should be cancelled: it starts in an edge zone and is not on a control. */
export function startsInEdgeZone(x: number, viewWidth: number, zone: number, target: EventTarget | null): boolean {
  if (x > zone && x < viewWidth - zone) return false;
  return !(typeof Element !== 'undefined' && target instanceof Element && target.closest(CONTROLS));
}

export function blockEdgeSwipe(root: HTMLElement): () => void {
  const zone = edgeZoneWidth(root);
  const onStart = (e: TouchEvent) => {
    const t = e.touches[0];
    if (!t || e.touches.length !== 1) return;
    if (startsInEdgeZone(t.clientX, document.documentElement.clientWidth, zone, e.target) && e.cancelable) e.preventDefault();
  };
  root.addEventListener('touchstart', onStart, { passive: false });
  return () => root.removeEventListener('touchstart', onStart);
}
