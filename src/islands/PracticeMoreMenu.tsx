/**
 * The phone's "more" menu in the practice top bar. On a phone the bar keeps back, the calculator and this button (plus the
 * logo); the rest (hide or show the tools, close practice) lives here, so every function stays on every device (D-48).
 * A disclosure: a button with aria-expanded and a short list of real button and link items. Escape closes it and gives focus
 * back to the button; a tap or tab outside closes it. It is only drawn on a phone (CSS in math-board.css); wider screens
 * show the same controls in the bar itself.
 */
import { useEffect, useId, useRef, useState } from 'react';
import { Icon } from './ScratchBoardParts';

interface Props {
  /** The tools are hidden (the clean-board mode). */
  focus: boolean;
  toggleFocus: () => void;
  closeHref: string;
  closeLabel: string;
}

export default function PracticeMoreMenu({ focus, toggleFocus, closeHref, closeLabel }: Props) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const listId = useId();

  useEffect(() => {
    if (!open) return;
    const away = (e: Event) => { if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('pointerdown', away);
    return () => document.removeEventListener('pointerdown', away);
  }, [open]);

  const close = (refocus: boolean) => { setOpen(false); if (refocus) buttonRef.current?.focus(); };

  return (
    <div
      className="mb-menu"
      data-phone-only="true"
      ref={rootRef}
      onKeyDown={(e) => { if (e.key === 'Escape' && open) { e.stopPropagation(); close(true); } }}
      onBlur={(e) => { if (open && !e.currentTarget.contains(e.relatedTarget as Node | null)) setOpen(false); }}
    >
      <button ref={buttonRef} type="button" className="mb-btn" aria-label="more" aria-expanded={open} aria-controls={open ? listId : undefined} onClick={() => setOpen(!open)} data-testid="practice-more">
        <Icon name="more" />
      </button>
      {open ? (
        <ul className="mb-menu-list" id={listId} data-testid="practice-more-list">
          <li>
            <button type="button" className="mb-menu-item" onClick={() => { toggleFocus(); close(true); }} data-testid="practice-more-focus">
              <Icon name="eye" size={20} />
              <span>{focus ? 'show the tools' : 'hide the tools'}</span>
            </button>
          </li>
          <li>
            <a className="mb-menu-item" href={closeHref} data-testid="practice-more-close">
              <Icon name="close" size={20} />
              <span>{closeLabel}</span>
            </a>
          </li>
        </ul>
      ) : null}
    </div>
  );
}
