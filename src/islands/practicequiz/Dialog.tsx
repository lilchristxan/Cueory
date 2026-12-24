import { useEffect, useId, useRef, type ReactNode, type RefObject } from 'react';
import { Icon } from './icons';

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

interface DialogProps {
  title: string;
  onClose: () => void;
  /** What Escape does, when something inside the dialog closes first. Defaults to closing the dialog. */
  onEscape?: () => void;
  children: ReactNode;
  footer?: ReactNode;
  /** The tab row between the heading and the body (the import dialog). */
  tabs?: ReactNode;
  size?: 'small' | 'large';
  /** What to focus on open. Defaults to the first control in the body. */
  initialFocus?: string;
  /** A control that stays on the page, for when the opener is gone by the time the dialog closes. */
  returnFocus?: RefObject<HTMLElement | null>;
}

/**
 * A modal dialog: Escape closes it, Tab stays inside it, and focus returns to the control that opened it. Full screen
 * on a phone (practice-quiz.css).
 */
export function Dialog({ title, onClose, onEscape, children, footer, tabs, size = 'small', initialFocus, returnFocus }: DialogProps) {
  const id = useId();
  const box = useRef<HTMLDivElement>(null);
  const escape = useRef(onClose);
  escape.current = onEscape ?? onClose;
  const opener = useRef<HTMLElement | null>(typeof document === 'undefined' ? null : (document.activeElement as HTMLElement | null));

  useEffect(() => {
    const target = initialFocus ? box.current?.querySelector<HTMLElement>(initialFocus) : box.current?.querySelector<HTMLElement>(`.pq-dialog-body ${FOCUSABLE.split(', ').join(', .pq-dialog-body ')}`);
    (target ?? box.current?.querySelector<HTMLElement>(FOCUSABLE))?.focus();
    const back = opener.current;
    return () => (returnFocus?.current ?? back)?.focus();
    // Focus moves once, when the dialog opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Listens on the document, not the dialog: a click on a blank part of it drops focus to the page, and Escape and Tab
  // must still work from there.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      // The break note, and the break ideas it opens, can be on top. They have their own keys.
      if (document.querySelector('dialog[open]') || document.activeElement?.closest('[data-glove-note]')) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        escape.current();
        return;
      }
      if (event.key !== 'Tab') return;
      const stops = [...(box.current?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? [])].filter((el) => el.offsetParent !== null || el === document.activeElement);
      if (stops.length === 0) return;
      const first = stops[0]!;
      const last = stops[stops.length - 1]!;
      const inside = Boolean(box.current?.contains(document.activeElement));
      if (event.shiftKey && (!inside || document.activeElement === first)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (!inside || document.activeElement === last)) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, []);

  return (
    <div className="pq-scrim" data-testid="pq-scrim">
      <div ref={box} className="pq-dialog" data-size={size} role="dialog" aria-modal="true" aria-labelledby={id}>
        <div className="pq-dialog-head">
          <h2 id={id} className="pq-dialog-title">{title}</h2>
          <button type="button" className="pq-icon-button" aria-label="Close" onClick={onClose}><Icon name="close" /></button>
        </div>
        {tabs}
        <div className="pq-dialog-body">{children}</div>
        {footer ? <div className="pq-dialog-foot">{footer}</div> : null}
      </div>
    </div>
  );
}
