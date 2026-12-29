/**
 * Puts focus back on a control after a modal card closes. Safari's engine can drop a focus() call made on the first
 * frame, while the page behind the card is still inert, so this asks again on the next few frames. It gives up as soon
 * as the control has focus or the person has moved focus somewhere real (anything other than the page itself).
 */
export function focusBack(target: () => HTMLElement | null, frames = 30, doc: Document = document): void {
  // Closing a card can leave focus on its close button until the hidden state is
  // applied. That stale modal focus is not the person choosing to move on.
  const focusAtClose = doc.activeElement;
  const attempt = (left: number) => {
    const el = target();
    if (!el) return;
    const settled = () => doc.activeElement === el || (
      doc.activeElement !== null && doc.activeElement !== doc.body && doc.activeElement !== focusAtClose
    );
    if (settled()) return; // never takes focus from where the person has put it, on the first frame or a retry
    if (!el.closest?.('[inert]')) el.focus();
    if (settled() || left <= 0) return;
    requestAnimationFrame(() => attempt(left - 1));
  };
  requestAnimationFrame(() => attempt(frames));
}
