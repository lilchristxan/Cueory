import { useEffect, useRef, type RefObject } from 'react';

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * After the render that removed (or turned off) the control that had focus, puts focus on `target`, but only while focus is
 * still lost: a student who already moved on keeps their place.
 */
export function focusIfLost(target: () => HTMLElement | null | undefined): void {
  requestAnimationFrame(() => {
    const active = document.activeElement;
    if (active && active !== document.body && active.isConnected && !active.matches(':disabled')) return;
    target()?.focus();
  });
}

/** The open dialogs, the topmost last: only that one hears the keys. */
const openDialogs: object[] = [];

/**
 * Handles Escape and Tab for a modal dialog on `document` in capture phase (same pattern as practicequiz/Dialog.tsx),
 * whether focus is inside the dialog or dropped onto the page. Yields to an open native `<dialog>` or break note on top,
 * and stops propagation + prevents default so one Escape closes only one thing.
 */
export function useLostDialogKeys(open: boolean, dialog: RefObject<HTMLElement | null>, onEscape: () => void): void {
  const escape = useRef(onEscape);
  escape.current = onEscape;
  useEffect(() => {
    if (!open) return;
    openDialogs.push(escape);
    const onKey = (event: KeyboardEvent) => {
      // The break note, and the break ideas it opens, can be on top. They have their own keys.
      if (document.querySelector('dialog[open]') || document.activeElement?.closest('[data-glove-note]')) return;
      if (!dialog.current || openDialogs.at(-1) !== escape) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation(); // one Escape closes one thing
        escape.current();
        return;
      }
      if (event.key !== 'Tab') return;
      const stops = [...dialog.current.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => el.offsetParent !== null || el === document.activeElement);
      if (stops.length === 0) return;
      const first = stops[0]!;
      const last = stops[stops.length - 1]!;
      const inside = dialog.current.contains(document.activeElement);
      if (event.shiftKey && (!inside || document.activeElement === first)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (!inside || document.activeElement === last)) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKey, true);
    return () => {
      openDialogs.splice(openDialogs.indexOf(escape), 1);
      document.removeEventListener('keydown', onKey, true);
    };
  }, [open, dialog]);
}
