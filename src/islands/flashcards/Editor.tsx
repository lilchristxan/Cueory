import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { addCard, deleteCard, moveCardTo, setTitle, swapSides, updateCard, type Deck } from './deck';
import { Icon } from './icons';

interface Props {
  deck: Deck;
  onChange: (deck: Deck) => void;
  onImport: () => void;
  importButton?: { current: HTMLButtonElement | null };
  phone: boolean;
}

type Control = 'up' | 'down' | 'handle' | 'front' | 'back' | 'add';

/**
 * The set builder: a title and a list of cards, each with a term and a definition. Cards move with the up and down
 * buttons, with the arrow keys on the drag handle, with Alt and the arrow keys in a field, or by dragging the handle.
 */
export function Editor({ deck, onChange, onImport, importButton, phone }: Props) {
  const list = useRef<HTMLOListElement>(null);
  const focusNext = useRef<{ id: string | null; control: Control } | null>(null);
  const [drag, setDrag] = useState<{ id: string; over: number } | null>(null);
  const [announce, setAnnounce] = useState('');

  useEffect(() => {
    const target = focusNext.current;
    if (!target) return;
    focusNext.current = null;
    const selector = target.id ? `[data-card-id="${target.id}"] [data-control="${target.control}"]` : `[data-control="${target.control}"]`;
    document.querySelector<HTMLElement>(selector)?.focus();
  });

  const last = deck.cards.length - 1;

  const move = (id: string, to: number, control: Control) => {
    const from = deck.cards.findIndex((card) => card.id === id);
    const clamped = Math.max(0, Math.min(last, to));
    if (from < 0 || clamped === from) return;
    focusNext.current = { id, control };
    onChange(moveCardTo(deck, id, clamped));
    setAnnounce(`Card moved to position ${clamped + 1} of ${deck.cards.length}`);
  };

  const add = () => {
    const made = addCard(deck);
    focusNext.current = { id: made.card.id, control: 'front' };
    onChange(made.deck);
  };

  const remove = (id: string) => {
    const index = deck.cards.findIndex((card) => card.id === id);
    const next = deleteCard(deck, id);
    const neighbour = deck.cards[index + 1] ?? deck.cards[index - 1];
    focusNext.current = neighbour && next.cards.some((card) => card.id === neighbour.id) ? { id: neighbour.id, control: 'front' } : { id: next.cards[0]?.id ?? null, control: 'front' };
    onChange(next);
    setAnnounce('Card deleted');
  };

  const fieldKeys = (event: KeyboardEvent<HTMLInputElement>, id: string, control: Control) => {
    if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
      event.preventDefault();
      add();
    } else if (event.altKey && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) {
      event.preventDefault();
      const from = deck.cards.findIndex((card) => card.id === id);
      move(id, from + (event.key === 'ArrowUp' ? -1 : 1), control);
    }
  };

  const handleKeys = (event: KeyboardEvent<HTMLButtonElement>, id: string) => {
    if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
    event.preventDefault();
    const from = deck.cards.findIndex((card) => card.id === id);
    move(id, from + (event.key === 'ArrowUp' ? -1 : 1), 'handle');
  };

  const overIndex = (y: number): number => {
    const rows = Array.from(list.current?.querySelectorAll<HTMLElement>('[data-card-id]') ?? []);
    let place = rows.length - 1;
    for (let i = 0; i < rows.length; i += 1) {
      const box = rows[i]!.getBoundingClientRect();
      if (y < box.top + box.height / 2) {
        place = i;
        break;
      }
    }
    return place;
  };

  const dragStart = (event: PointerEvent<HTMLButtonElement>, id: string) => {
    if (event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    setDrag({ id, over: deck.cards.findIndex((card) => card.id === id) });
  };
  const dragMove = (event: PointerEvent<HTMLButtonElement>) => {
    if (!drag) return;
    const over = overIndex(event.clientY);
    if (over !== drag.over) setDrag({ ...drag, over });
  };
  const dragEnd = (event: PointerEvent<HTMLButtonElement>, cancel = false) => {
    if (!drag) return;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    const finished = drag;
    setDrag(null);
    if (!cancel) move(finished.id, finished.over, 'handle');
  };

  return (
    <div className="fc-edit" data-testid="flashcards-editor">
      <div className="fc-title-row">
        <div className="fc-title-box">
          <label className="fc-label" htmlFor="fc-title">Title</label>
          <input id="fc-title" className="fc-input" data-title value={deck.title} maxLength={120} autoComplete="off" onChange={(event) => onChange(setTitle(deck, event.target.value))} />
        </div>
        <div className="fc-title-actions">
          <button ref={importButton} type="button" className="fc-button" data-quiet data-large={phone ? undefined : ''} onClick={onImport}>
            <Icon name="import" />
            Import
          </button>
          <button type="button" className="fc-button" data-quiet data-large={phone ? undefined : ''} aria-label={phone ? 'Swap all terms and definitions' : undefined} onClick={() => onChange(swapSides(deck))}>
            <Icon name="swap" />
            {phone ? 'Swap' : 'Swap terms and definitions'}
          </button>
        </div>
      </div>
      <ol className="fc-cards" ref={list} aria-label="Cards">
        {deck.cards.map((card, index) => (
          <li
            key={card.id}
            className="fc-card"
            data-card-id={card.id}
            data-dragging={drag?.id === card.id ? '' : undefined}
            data-target={drag && drag.id !== card.id && drag.over === index ? '' : undefined}
          >
            <div className="fc-card-top">
              <span className="fc-index" aria-hidden="true">{index + 1}</span>
              <span className="fc-spacer" />
              <button type="button" className="fc-icon-button" data-control="up" aria-label="Move up" aria-disabled={index === 0 ? true : undefined} onClick={() => index > 0 && move(card.id, index - 1, 'up')}>
                <Icon name="up" />
              </button>
              <button type="button" className="fc-icon-button" data-control="down" aria-label="Move down" aria-disabled={index === last ? true : undefined} onClick={() => index < last && move(card.id, index + 1, 'down')}>
                <Icon name="down" />
              </button>
              <button
                type="button"
                className="fc-icon-button fc-handle"
                data-control="handle"
                aria-label="Drag to reorder"
                onKeyDown={(event) => handleKeys(event, card.id)}
                onPointerDown={(event) => dragStart(event, card.id)}
                onPointerMove={dragMove}
                onPointerUp={(event) => dragEnd(event)}
                onPointerCancel={(event) => dragEnd(event, true)}
              >
                <Icon name="drag" />
              </button>
              <button type="button" className="fc-icon-button" data-control="delete" aria-label="Delete card" onClick={() => remove(card.id)}>
                <Icon name="trash" />
              </button>
            </div>
            <div className="fc-fields">
              <div className="fc-field-box">
                <label className="fc-label" htmlFor={`${card.id}-front`}>Term</label>
                <input id={`${card.id}-front`} className="fc-input" data-control="front" aria-label={`Term, card ${index + 1}`} value={card.front} autoComplete="off" onChange={(event) => onChange(updateCard(deck, card.id, { front: event.target.value }))} onKeyDown={(event) => fieldKeys(event, card.id, 'front')} />
              </div>
              <div className="fc-field-box">
                <label className="fc-label" htmlFor={`${card.id}-back`}>Definition</label>
                <input id={`${card.id}-back`} className="fc-input" data-control="back" aria-label={`Definition, card ${index + 1}`} value={card.back} autoComplete="off" onChange={(event) => onChange(updateCard(deck, card.id, { back: event.target.value }))} onKeyDown={(event) => fieldKeys(event, card.id, 'back')} />
              </div>
            </div>
          </li>
        ))}
      </ol>
      <button type="button" className="fc-add" data-control="add" onClick={add}>
        <Icon name="plus" />
        Add card
      </button>
      <p className="sr-only" role="status" aria-live="polite">{announce}</p>
    </div>
  );
}
