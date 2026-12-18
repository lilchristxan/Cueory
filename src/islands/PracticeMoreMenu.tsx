/**
 * The phone's "more" menu in the practice top bar. On a phone the bar keeps back, the calculator and this button (plus the
 * logo); the rest (hide or show the tools, close practice) lives here, so every function stays on every device (D-48).
 * A disclosure: a button with aria-expanded and a short list of real button and link items. Escape closes it and gives focus
 * back to the button; a tap or tab outside closes it. It is only drawn on a phone (CSS in math-board.css); wider screens
 * show the same controls in the bar itself.
 */
import { useEffect, useId, useRef, useState } from 'react';
import { Icon, TachyyyTile } from './ScratchBoardParts';
import { fullscreenActive, fullscreenAvailable, fullscreenLabel, toggleFullscreen, watchFullscreen } from '../scripts/fullscreen';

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
  /** The practice pages hide the bar's full-screen button on a phone, so the menu carries it (D-48). Shown only where the browser supports full screen. */
  fullscreen?: boolean;
}

/** Dots are drawn as stroked points, so they need a heavier stroke than the line icons to read at the same weight. */
export const MORE_WEIGHT = 4;

export default function PracticeMoreMenu({ focus, toggleFocus, closeHref, closeLabel, race, toggleRace, fullscreen }: Props) {
  const [open, setOpen] = useState(false);
  const [fsAvailable, setFsAvailable] = useState(false);
  const [fsActive, setFsActive] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const listId = useId();

  useEffect(() => {
    if (!fullscreen) return;
    setFsAvailable(fullscreenAvailable());
    setFsActive(fullscreenActive());
    return watchFullscreen(setFsActive);
  }, [fullscreen]);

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
          {fullscreen && fsAvailable ? (
            <li>
              <button type="button" className="mb-menu-item" aria-pressed={fsActive} onClick={() => { void toggleFullscreen(); close(true); }} data-testid="practice-more-fullscreen">
                <svg aria-hidden="true" focusable="false" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <path d={fsActive ? 'M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5' : 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5'} />
                </svg>
                <span>{fullscreenLabel(fsActive)}</span>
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
