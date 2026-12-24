import { useEffect, useId, useRef, useState } from 'react';
import type { BlankSeg } from './model';
import { Icon } from './icons';

interface Props {
  blank: BlankSeg;
  onClose: () => void;
  onAdd: (value: string) => void;
  onRemoveAlt: (alt: string) => void;
  onRemove: () => void;
}

/** Edits one blank: the answers also accepted, and removing the blank. Escape or the close button hands focus back to the chip. */
export function BlankPopover({ blank, onClose, onAdd, onRemoveAlt, onRemove }: Props) {
  const [value, setValue] = useState('');
  const box = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const fieldId = useId();

  useEffect(() => {
    input.current?.focus();
    const outside = (event: PointerEvent) => {
      if (box.current && !box.current.contains(event.target as Node) && !(event.target as HTMLElement).closest('.fi-chip-wrap')) onClose();
    };
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** Closes the popover and hands focus back to the blank's chip, for Escape and the close button alike. */
  const close = () => {
    const chip = box.current?.parentElement?.querySelector<HTMLElement>('.fi-chip');
    onClose();
    requestAnimationFrame(() => chip?.focus());
  };

  const add = () => {
    if (!value.trim()) return;
    onAdd(value);
    setValue('');
    input.current?.focus();
  };

  return (
    <div
      ref={box}
      className="fi-popover"
      role="dialog"
      aria-label="Edit blank"
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
          close();
        }
      }}
    >
      <div className="fi-popover-head">
        <div className="fi-popover-word">{blank.word}</div>
        <button type="button" className="fi-icon-button" aria-label="Close" onClick={close}><Icon name="close" /></button>
      </div>
      <div className="fi-popover-field">
        <label className="fi-label" htmlFor={`${fieldId}`}>Also accept</label>
        <div className="fi-popover-add">
          <input
            ref={input}
            id={`${fieldId}`}
            className="fi-input"
            value={value}
            autoComplete="off"
            onChange={(event) => setValue(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                add();
              }
            }}
          />
          <button type="button" className="fi-button fi-button-quiet" onClick={add}>Add</button>
        </div>
      </div>
      {blank.alts.length ? (
        <ul className="fi-alts">
          {blank.alts.map((alt) => (
            <li key={alt} className="fi-alt">
              {alt}
              <button type="button" className="fi-alt-remove" aria-label={`Remove ${alt}`} onClick={() => { onRemoveAlt(alt); input.current?.focus(); }}><Icon name="close" size={16} /></button>
            </li>
          ))}
        </ul>
      ) : null}
      <div className="fi-popover-rule" />
      <button type="button" className="fi-button fi-button-quiet fi-wide" onClick={onRemove}><Icon name="trash" />Remove blank</button>
    </div>
  );
}
