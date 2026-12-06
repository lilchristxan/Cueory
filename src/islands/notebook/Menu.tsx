import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from 'react';
import { Icon } from './icons';

export interface MenuItem {
  id: string;
  label: string;
  icon?: ReactNode;
  onSelect?: () => void;
  children?: MenuItem[];
  /** Shown under the list of a flyout with no items. */
  emptyText?: string;
  disabled?: boolean;
  /** The current choice: a check mark and aria-current, never colour alone. */
  current?: boolean;
  separatorBefore?: boolean;
}

export type CloseReason = 'escape' | 'select' | 'outside' | 'tab';

interface MenuProps {
  label: string;
  items: MenuItem[];
  onClose: (reason: CloseReason) => void;
  className?: string;
  /** Keep keyboard focus where it is (the "/" menu): the highlighted row is activeId, set by the owner. */
  passive?: boolean;
  activeId?: string | null;
  onActive?: (id: string) => void;
  /** The button that opened the menu; pressing it again is not an outside click. */
  ignore?: RefObject<HTMLElement | null>;
  /** Which row's flyout is open, when the owner (the "/" menu) drives it from the keyboard. */
  openFlyoutId?: string | null;
  id?: string;
}

/**
 * One menu: rows are real buttons with role="menuitem". Arrow keys, Home and End move between rows, Right opens a flyout,
 * Left or Escape closes it, Escape closes the menu and Tab leaves it. A passive menu leaves focus in the editor.
 */
export function Menu({ label, items, onClose, className, passive = false, activeId = null, onActive, ignore, id, openFlyoutId = null }: MenuProps) {
  const wrap = useRef<HTMLDivElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const [flyout, setFlyout] = useState<string | null>(null);

  useEffect(() => {
    if (passive) return;
    root.current?.querySelector<HTMLElement>(':scope > [role="menuitem"]:not([disabled])')?.focus();
  }, [passive]);

  useEffect(() => {
    if (passive) return;
    const away = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (!target || wrap.current?.contains(target) || ignore?.current?.contains(target)) return;
      onClose('outside');
    };
    document.addEventListener('pointerdown', away, true);
    return () => document.removeEventListener('pointerdown', away, true);
  }, [passive, onClose, ignore]);

  const closeFlyout = (refocus: boolean) => {
    const id = flyout;
    setFlyout(null);
    if (refocus && id) requestAnimationFrame(() => root.current?.querySelector<HTMLElement>(`[data-menu-id="${id}"]`)?.focus());
  };

  const rows = () => Array.from(root.current?.querySelectorAll<HTMLElement>(':scope > [role="menuitem"]:not([disabled])') ?? []);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (passive) return;
    const list = rows();
    const index = list.indexOf(document.activeElement as HTMLElement);
    const move = (to: number) => {
      event.preventDefault();
      list[(to + list.length) % list.length]?.focus();
    };
    if (event.key === 'ArrowDown') move(index + 1);
    else if (event.key === 'ArrowUp') move(index < 0 ? list.length - 1 : index - 1);
    else if (event.key === 'Home') move(0);
    else if (event.key === 'End') move(list.length - 1);
    else if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      onClose('escape');
    } else if (event.key === 'Tab') onClose('tab');
  };

  const shownFlyout = passive ? (openFlyoutId ?? flyout) : flyout;
  const flyoutItem = items.find((item) => item.id === shownFlyout && item.children !== undefined);

  return (
    <div ref={wrap} className={`nb-menu-wrap ${className ?? ''}`.trim()}>
    <div ref={root} id={id} role="menu" aria-label={label} className="nb-menu" onKeyDown={onKeyDown}>
      {items.length === 0 ? <p className="nb-menu-empty">No matches</p> : null}
      {items.map((item) => {
        const hasFlyout = item.children !== undefined;
        const open = shownFlyout === item.id;
        return (
          <MenuRow
            key={item.id}
            item={item}
            hasFlyout={hasFlyout}
            open={open}
            passive={passive}
            active={passive && activeId === item.id}
            onActive={onActive}
            onOpenFlyout={() => setFlyout(item.id)}
            onSelectDone={() => onClose('select')}
          />
        );
      })}
    </div>
    {flyoutItem ? (
      <div
        className="nb-flyout"
        onKeyDown={(event) => {
          if (event.key === 'ArrowLeft') {
            event.preventDefault();
            event.stopPropagation();
            closeFlyout(true);
          }
        }}
      >
        {flyoutItem.children!.length > 0 ? (
          <Menu
            label={flyoutItem.label}
            items={flyoutItem.children!}
            onClose={(reason) => {
              if (reason === 'escape') closeFlyout(true);
              else if (reason === 'outside') closeFlyout(false);
              else onClose(reason);
            }}
          />
        ) : (
          <div
            role="menu"
            aria-label={flyoutItem.label}
            className="nb-menu"
            onKeyDown={(event) => {
              if (event.key === 'Escape') {
                event.stopPropagation();
                closeFlyout(true);
              }
            }}
          >
            <p className="nb-menu-empty" role="menuitem" aria-disabled="true" tabIndex={0} ref={(node) => { if (!passive) node?.focus(); }}>
              {flyoutItem.emptyText ?? 'Nothing here yet'}
            </p>
          </div>
        )}
      </div>
    ) : null}
    </div>
  );
}

interface RowProps {
  item: MenuItem;
  hasFlyout: boolean;
  open: boolean;
  passive: boolean;
  active: boolean;
  onActive?: (id: string) => void;
  onOpenFlyout: () => void;
  onSelectDone: () => void;
}

function MenuRow({ item, hasFlyout, open, passive, active, onActive, onOpenFlyout, onSelectDone }: RowProps) {
  const choose = () => {
    if (item.disabled) return;
    if (hasFlyout) {
      onOpenFlyout();
      return;
    }
    item.onSelect?.();
    onSelectDone();
  };
  return (
    <>
      {item.separatorBefore ? <div className="nb-menu-rule" role="separator" /> : null}
      <button
        type="button"
        role="menuitem"
        id={passive ? `nb-opt-${item.id}` : undefined}
        data-menu-id={item.id}
        className="nb-menu-row"
        data-active={active ? '' : undefined}
        disabled={item.disabled}
        aria-haspopup={hasFlyout ? 'menu' : undefined}
        aria-expanded={hasFlyout ? open : undefined}
        aria-current={item.current ? 'true' : undefined}
        tabIndex={passive ? -1 : 0}
        onMouseDown={passive ? (event) => event.preventDefault() : undefined}
        onPointerEnter={passive ? (event) => { if (event.pointerType === 'mouse') onActive?.(item.id); } : undefined}
        onClick={choose}
        onKeyDown={(event) => {
          if (hasFlyout && (event.key === 'ArrowRight' || event.key === 'Enter' || event.key === ' ')) {
            event.preventDefault();
            event.stopPropagation();
            onOpenFlyout();
          }
        }}
      >
        <span className="nb-menu-icon">{item.icon}</span>
        <span className="nb-menu-label">{item.label}</span>
        {item.current ? <Icon name="check" size={18} /> : null}
        {hasFlyout ? <Icon name="right" size={18} /> : null}
      </button>
    </>
  );
}
