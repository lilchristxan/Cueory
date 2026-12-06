/**
 * Puts focus back on a control after a modal card closes. Safari's engine can drop a focus() call made on the first
 * frame, while the page behind the card is still inert, so this asks again on the next few frames. It gives up as soon
 * as the control has focus or the person has moved focus somewhere real (anything other than the page itself).
 */
export function focusBack(target: () => HTMLElement | null, frames = 6, doc: Document = document): void {
  const startingFocus = doc.activeElement;
  const attempt = (left: number) => {
    const el = target();
    if (!el) return;
    const settled = () => doc.activeElement === el || (doc.activeElement !== null && doc.activeElement !== doc.body);
    if (doc.activeElement === el) return;
    // The first attempt may still need to restore focus from the closing dialog. Do not override a different
    // meaningful focus that arrived while waiting for that frame, or any meaningful focus on later retries.
    if (settled() && (left < frames || doc.activeElement !== startingFocus)) return;
    el.focus();
    if (settled() || left <= 0) return;
    requestAnimationFrame(() => attempt(left - 1));
  };
  requestAnimationFrame(() => attempt(frames));
}
