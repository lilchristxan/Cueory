import { useEffect, useRef, type KeyboardEvent, type ReactNode, type RefObject } from 'react';

export interface MoreMenuItem {
  id: string;
  label: string;
  icon?: ReactNode;
  onSelect: () => void;
  separatorBefore?: boolean;
}

interface Props {
  label: string;
  heading: string;
  items: MoreMenuItem[];
  /** The button that opened the menu, so pressing it again is not an outside click. */
  opener: RefObject<HTMLElement | null>;
  onClose: (returnFocus: boolean) => void;
}

/** The More actions menu: real buttons with role="menuitem"; arrows, Home and End move, Escape and Tab close. */
export function MoreMenu({ label, heading, items, opener, onClose }: Props) {
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    root.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
    const away = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (!target || root.current?.contains(target) || opener.current?.contains(target)) return;
      onClose(false);
    };
    document.addEventListener('pointerdown', away, true);
    return () => document.removeEventListener('pointerdown', away, true);
  }, [onClose, opener]);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const rows = [...(root.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])];
    const at = rows.indexOf(document.activeElement as HTMLElement);
    const go = (index: number) => {
      event.preventDefault();
      rows[(index + rows.length) % rows.length]?.focus();
    };
    if (event.key === 'ArrowDown') go(at + 1);
    else if (event.key === 'ArrowUp') go(at - 1);
    else if (event.key === 'Home') go(0);
    else if (event.key === 'End') go(rows.length - 1);
    else if (event.key === 'Escape') {
      event.preventDefault();
      onClose(true);
    } else if (event.key === 'Tab') {
      // The menu unmounts before the browser moves focus, so hand focus to the opener first: Tab then carries on from
      // there, as if the menu had never been open, instead of restarting from the top of the page.
      opener.current?.focus();
      onClose(false);
    }
  };

  return (
    <div ref={root} className="pq-menu" role="menu" aria-label={label} onKeyDown={onKeyDown}>
      <div className="pq-menu-heading" aria-hidden="true">{heading}</div>
      {items.map((item) => (
        <div key={item.id} className="pq-menu-entry">
          {item.separatorBefore ? <div className="pq-menu-rule" role="separator" /> : null}
          <button type="button" role="menuitem" className="pq-menu-item" onClick={item.onSelect}>
            {item.icon}
            {item.label}
          </button>
        </div>
      ))}
    </div>
  );
}
