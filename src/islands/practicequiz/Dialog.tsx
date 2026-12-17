import { useEffect, useId, useRef, type KeyboardEvent, type ReactNode, type RefObject } from 'react';
import { Icon } from './icons';

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

interface DialogProps {
  title: string;
  onClose: () => void;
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
export function Dialog({ title, onClose, children, footer, tabs, size = 'small', initialFocus, returnFocus }: DialogProps) {
  const id = useId();
  const box = useRef<HTMLDivElement>(null);
  const opener = useRef<HTMLElement | null>(typeof document === 'undefined' ? null : (document.activeElement as HTMLElement | null));

  useEffect(() => {
    const target = initialFocus ? box.current?.querySelector<HTMLElement>(initialFocus) : box.current?.querySelector<HTMLElement>(`.pq-dialog-body ${FOCUSABLE.split(', ').join(', .pq-dialog-body ')}`);
    (target ?? box.current?.querySelector<HTMLElement>(FOCUSABLE))?.focus();
    const back = opener.current;
    return () => (returnFocus?.current ?? back)?.focus();
    // Focus moves once, when the dialog opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') {
      event.stopPropagation();
      onClose();
      return;
    }
    if (event.key !== 'Tab') return;
    const stops = [...(box.current?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? [])].filter((el) => el.offsetParent !== null || el === document.activeElement);
    if (stops.length === 0) return;
    const first = stops[0]!;
    const last = stops[stops.length - 1]!;
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  };

  return (
    <div className="pq-scrim" data-testid="pq-scrim">
      <div ref={box} className="pq-dialog" data-size={size} role="dialog" aria-modal="true" aria-labelledby={id} onKeyDown={onKeyDown}>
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
