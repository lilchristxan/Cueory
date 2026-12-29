import { useEffect, useRef, type RefObject } from 'react';
import { claimEscape, hasOverlayOnTop } from '../escapeoverlay';

/**
 * A modal's keyboard behaviour: focus moves in when it opens, Tab stays inside, Escape closes, and focus goes back to
 * the control that opened it. A click on a blank part of the dialog drops focus to the page, so Tab brings it back in.
 */
export function useDialog(ref: RefObject<HTMLElement | null>, onClose: () => void, first?: RefObject<HTMLElement | null>): void {
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const root = ref.current;
    const focusable = () => Array.from(root?.querySelectorAll<HTMLElement>('button:not([disabled]), [href], input:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])') ?? []).filter((el) => el.offsetParent !== null || el === document.activeElement);
    (first?.current ?? focusable()[0])?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (hasOverlayOnTop()) return;
      if (claimEscape(event)) {
        close.current();
        return;
      }
      if (event.key !== 'Tab') return;
      const items = focusable();
      if (items.length === 0) return;
      const start = items[0]!;
      const end = items[items.length - 1]!;
      const inside = Boolean(root?.contains(document.activeElement));
      if (event.shiftKey && (!inside || document.activeElement === start)) {
        event.preventDefault();
        end.focus();
      } else if (!event.shiftKey && (!inside || document.activeElement === end)) {
        event.preventDefault();
        start.focus();
      }
    };
    document.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('keydown', onKey, true);
      if (opener?.isConnected) opener.focus();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
}
