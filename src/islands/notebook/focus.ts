import { useEffect, useRef, type RefObject } from 'react';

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

/**
 * A click on a dialog's plain text or on the dimmed page leaves focus nowhere, out of reach of the dialog's own keys. Until
 * focus is back inside, Escape and Tab are heard on the document.
 */
export function useLostDialogKeys(open: boolean, dialog: RefObject<HTMLElement | null>, onEscape: () => void): void {
  const escape = useRef(onEscape);
  escape.current = onEscape;
  useEffect(() => {
    if (!open) return;
    const lost = (event: KeyboardEvent) => {
      // The break note, and the break ideas it opens, can be on top. They have their own keys.
      if (document.querySelector('dialog[open]') || document.activeElement?.closest('[data-glove-note]')) return;
      if (!dialog.current || dialog.current.contains(document.activeElement)) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation(); // one Escape closes one thing
        escape.current();
        return;
      }
      if (event.key !== 'Tab') return;
      event.preventDefault();
      [...dialog.current.querySelectorAll<HTMLElement>('button')].at(event.shiftKey ? -1 : 0)?.focus();
    };
    document.addEventListener('keydown', lost, true);
    return () => document.removeEventListener('keydown', lost, true);
  }, [open, dialog]);
}
