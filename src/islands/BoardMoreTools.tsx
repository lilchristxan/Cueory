/**
 * The phone dock's "More tools" button and its small popover (redo, zoom, clear, and the tachyyy timer on the math pages).
 * Below the phone breakpoint the board's tools are one solid bottom dock in a single row; what does not fit in the row
 * lives here. A disclosure: a button with aria-expanded; Escape closes it and returns focus to the button; a tap or tab
 * outside closes it. It is only drawn on a phone (CSS in math-board.css); wider screens keep the floating layout.
 */
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { Icon } from './ScratchBoardParts';
import { MORE_WEIGHT } from './PracticeMoreMenu';

export default function BoardMoreTools({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const popId = useId();

  useEffect(() => {
    if (!open) return;
    const away = (e: Event) => { if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('pointerdown', away);
    return () => document.removeEventListener('pointerdown', away);
  }, [open]);

  return (
    <div
      className="mb-moretools"
      ref={rootRef}
      onKeyDown={(e) => { if (e.key === 'Escape' && open) { e.stopPropagation(); setOpen(false); buttonRef.current?.focus(); } }}
      onBlur={(e) => { if (open && !e.currentTarget.contains(e.relatedTarget as Node | null)) setOpen(false); }}
    >
      <button ref={buttonRef} type="button" className="mb-btn" data-v="bare" aria-label="More tools" aria-expanded={open} aria-controls={open ? popId : undefined} onClick={() => setOpen(!open)} data-testid="more-tools">
        <Icon name="more" sw={MORE_WEIGHT} />
      </button>
      {open ? <div className="mb-moretools-pop" id={popId} role="group" aria-label="More tools" data-testid="more-tools-pop">{children}</div> : null}
    </div>
  );
}
