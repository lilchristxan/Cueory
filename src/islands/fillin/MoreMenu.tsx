import { useEffect, useRef, type ReactNode } from 'react';

export interface MenuEntry { id: string; label: string; icon: ReactNode; onSelect: (returnTo: HTMLElement | null) => void }

/** The "More options" menu: a button that opens a short list. Arrow keys move, Enter chooses, Escape closes and returns focus. */
export function MoreMenu({ open, onToggle, onClose, entries, trigger }: { open: boolean; onToggle: () => void; onClose: () => void; entries: MenuEntry[]; trigger: ReactNode }) {
  const wrap = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    wrap.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
    const outside = (event: PointerEvent) => {
      if (wrap.current && !wrap.current.contains(event.target as Node)) onClose();
    };
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  return (
    <div className="fi-more" ref={wrap}>
      <button ref={button} type="button" className="fi-icon-button" aria-label="More options" aria-haspopup="menu" aria-expanded={open} onClick={onToggle}>
        {trigger}
      </button>
      {open ? (
        <div
          className="fi-menu"
          role="menu"
          aria-label="More options"
          onKeyDown={(event) => {
            const items = [...(wrap.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])];
            const at = items.indexOf(document.activeElement as HTMLElement);
            if (event.key === 'Escape') {
              event.preventDefault();
              event.stopPropagation();
              onClose();
              button.current?.focus();
            } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
              event.preventDefault();
              items[(at + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length]?.focus();
            } else if (event.key === 'Tab') onClose();
          }}
        >
          {entries.map((entry) => (
            <button key={entry.id} type="button" role="menuitem" className="fi-menu-item" onClick={() => { onClose(); entry.onSelect(button.current); }}>
              {entry.icon}{entry.label}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
