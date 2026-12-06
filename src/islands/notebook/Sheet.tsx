import { useEffect, useRef, type ReactNode } from 'react';
import { Icon } from './icons';

export interface SheetRow {
  id: string;
  label: string;
  icon?: ReactNode;
  onSelect: () => void;
  disabled?: boolean;
  current?: boolean;
  more?: boolean;
}

interface SheetProps {
  label: string;
  rows: SheetRow[];
  onClose: () => void;
  onBack?: () => void;
  emptyText?: string;
}

/** The phone's bottom sheet: a dimmed page behind it, big rows, Escape or a tap outside to close. */
export function Sheet({ label, rows, onClose, onBack, emptyText }: SheetProps) {
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    root.current?.querySelector<HTMLElement>('button:not([disabled])')?.focus();
  }, [label]);
  return (
    <>
      <div className="nb-scrim" onClick={(event) => { if (event.target === event.currentTarget) onClose(); }} aria-hidden="true" />
      <div
        ref={root}
        role="dialog"
        aria-modal="true"
        aria-label={label}
        className="nb-sheet"
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            event.stopPropagation();
            onClose();
          }
          if (event.key === 'Tab') {
            const focusable = Array.from(root.current?.querySelectorAll<HTMLElement>('button:not([disabled])') ?? []);
            const first = focusable[0];
            const last = focusable.at(-1);
            if (event.shiftKey && document.activeElement === first) {
              event.preventDefault();
              last?.focus();
            } else if (!event.shiftKey && document.activeElement === last) {
              event.preventDefault();
              first?.focus();
            }
          }
        }}
      >
        <div className="nb-sheet-grip" aria-hidden="true" />
        {onBack ? (
          <button type="button" className="nb-sheet-row" onClick={onBack}>
            <span className="nb-menu-icon"><Icon name="left" /></span>
            <span className="nb-menu-label">Back</span>
          </button>
        ) : null}
        {rows.length === 0 && emptyText ? <p className="nb-sheet-empty">{emptyText}</p> : null}
        {rows.map((row) => (
          <button key={row.id} type="button" className="nb-sheet-row" disabled={row.disabled} aria-current={row.current ? 'true' : undefined} onClick={row.onSelect}>
            <span className="nb-menu-icon">{row.icon}</span>
            <span className="nb-menu-label">{row.label}</span>
            {row.current ? <Icon name="check" size={18} /> : null}
            {row.more ? <Icon name="right" size={18} /> : null}
          </button>
        ))}
      </div>
    </>
  );
}
