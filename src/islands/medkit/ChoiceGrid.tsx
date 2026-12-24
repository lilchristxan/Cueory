/**
 * A grid of picture cards that behaves like a group of radio buttons: one tab stop, arrow keys move and select, Enter
 * and Space select. Pressing Enter on the card that is already selected is left to the page, which checks the answer.
 */
import { useRef, type KeyboardEvent, type ReactNode } from 'react';
import { moveIndex } from '../../lib/medkit/caseui';
import { Icon } from '../ScratchBoardParts';

export interface ChoiceOption<T extends string> {
  id: T;
  label: string;
  content: ReactNode;
}

export function ChoiceGrid<T extends string>(props: { name: string; options: Array<ChoiceOption<T>>; value: T | null; onChange: (id: T) => void; columns?: 2 | 3 | 4 }) {
  const { name, options, value, onChange, columns = 3 } = props;
  const refs = useRef<Array<HTMLDivElement | null>>([]);
  const selected = options.findIndex((o) => o.id === value);
  const tabStop = selected >= 0 ? selected : 0;

  const onKey = (i: number) => (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === ' ' || (e.key === 'Enter' && options[i].id !== value)) {
      e.preventDefault();
      e.nativeEvent.preventDefault();
      onChange(options[i].id);
      return;
    }
    const n = moveIndex(i, e.key, options.length);
    if (n === null) return;
    e.preventDefault();
    onChange(options[n].id);
    refs.current[n]?.focus();
  };

  return (
    <div className="mk-choices" role="radiogroup" aria-label={name} data-cols={columns}>
      {options.map((o, i) => {
        const on = o.id === value;
        return (
          <div
            key={o.id}
            ref={(el) => { refs.current[i] = el; }}
            className="mk-choice"
            role="radio"
            aria-checked={on}
            aria-label={o.label}
            tabIndex={i === tabStop ? 0 : -1}
            data-testid={`choice-${o.id}`}
            onClick={() => onChange(o.id)}
            onKeyDown={onKey(i)}
          >
            <span className="mk-choice-art" aria-hidden="true">{o.content}</span>
            <span className="mk-choice-tick" aria-hidden="true"><Icon name="check" size={16} sw={2.6} /></span>
          </div>
        );
      })}
    </div>
  );
}
