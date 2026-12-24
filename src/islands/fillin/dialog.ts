import { useEffect, useRef } from 'react';

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * Makes a container behave like a modal dialog: focus moves in when it opens, Tab stays inside, Escape closes it, and focus
 * goes back to what opened it. The page behind is set inert so a screen reader or a stray click cannot reach it. Keys are
 * heard on the whole document, because a click on the dimmed page or on plain text in the dialog leaves focus on neither.
 */
export function useModal(open: boolean, onClose: () => void, returnFocus?: HTMLElement | null) {
  const box = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  const target = useRef(returnFocus);
  target.current = returnFocus;
  useEffect(() => {
    if (!open || !box.current) return;
    const node = box.current;
    const opener = target.current ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null);
    const first = node.querySelector<HTMLElement>('[data-autofocus]') ?? node.querySelector<HTMLElement>(FOCUSABLE);
    first?.focus();
    const root = node.closest('[data-fi-root]');
    const behind = root ? [...root.children].filter((child) => child !== node && !child.contains(node)) : [];
    behind.forEach((child) => child.setAttribute('inert', ''));
    const keydown = (event: KeyboardEvent) => {
      // The break note, and the break ideas it opens, can be on top. They have their own keys.
      if (document.querySelector('dialog[open]') || document.activeElement?.closest('[data-glove-note]')) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        close.current();
        return;
      }
      if (event.key !== 'Tab') return;
      const items = [...node.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((item) => item.offsetParent !== null || item === document.activeElement);
      if (!items.length) return;
      const firstItem = items[0]!;
      const lastItem = items[items.length - 1]!;
      const outside = !node.contains(document.activeElement);
      if (event.shiftKey && (outside || document.activeElement === firstItem)) {
        event.preventDefault();
        lastItem.focus();
      } else if (!event.shiftKey && (outside || document.activeElement === lastItem)) {
        event.preventDefault();
        firstItem.focus();
      }
    };
    document.addEventListener('keydown', keydown, true); // first, so one Escape does not also close the break note
    return () => {
      document.removeEventListener('keydown', keydown, true);
      behind.forEach((child) => child.removeAttribute('inert'));
      if (opener && document.contains(opener)) opener.focus();
    };
  }, [open]);
  return box;
}
