/**
 * The phone's "more" menu in the practice top bar. On a phone the bar keeps back, the calculator and this button (plus the
 * logo); the rest (hide or show the tools, close practice) lives here, so every function stays on every device (D-48).
 * A disclosure: a button with aria-expanded and a short list of real button and link items. Escape closes it and gives focus
 * back to the button; a tap or tab outside closes it. It is only drawn on a phone (CSS in math-board.css); wider screens
 * show the same controls in the bar itself.
 */
import { useEffect, useId, useRef, useState } from 'react';
import { Icon, TachyyyTile } from './ScratchBoardParts';

interface Props {
  /** The tools are hidden (the clean-board mode). */
  focus: boolean;
  toggleFocus: () => void;
  /** The practice pages add a close link; the study pages have none. */
  closeHref?: string;
  closeLabel?: string;
  /** The study pages move their tachyyy button here on a phone: the stopwatch state and its toggle. */
  race?: number | null;
  toggleRace?: () => void;
}

/** Dots are drawn as stroked points, so they need a heavier stroke than the line icons to read at the same weight. */
export const MORE_WEIGHT = 4;

export default function PracticeMoreMenu({ focus, toggleFocus, closeHref, closeLabel, race, toggleRace }: Props) {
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
      <button ref={buttonRef} type="button" className="mb-btn" aria-label="More" aria-expanded={open} aria-controls={open ? listId : undefined} onClick={() => setOpen(!open)} data-testid="practice-more">
        <Icon name="more" sw={MORE_WEIGHT} />
      </button>
      {open ? (
        <ul className="mb-menu-list" id={listId} data-testid="practice-more-list">
          <li>
            <button type="button" className="mb-menu-item" onClick={() => { toggleFocus(); close(true); }} data-testid="practice-more-focus">
              <Icon name="eye" size={20} />
              <span>{focus ? 'Show the tools' : 'Hide the tools'}</span>
            </button>
          </li>
          {toggleRace ? (
            <li>
              <button type="button" className="mb-menu-item" aria-pressed={race !== null && race !== undefined} onClick={() => { toggleRace(); close(true); }} data-testid="practice-more-race">
                <span className="mb-menu-tile" aria-hidden="true"><TachyyyTile /></span>
                <span>Tachyyy mode</span>
              </button>
            </li>
          ) : null}
          {closeHref ? (
            <li>
              <a className="mb-menu-item" href={closeHref} data-testid="practice-more-close">
                <Icon name="close" size={20} />
                <span>{closeLabel}</span>
              </a>
            </li>
          ) : null}
        </ul>
      ) : null}
    </div>
  );
}
