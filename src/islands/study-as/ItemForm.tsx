import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import type { ClozeItem, McqItem, SortItem, StudyItem, TermItem } from '../../study-set/types';
import { faultOf, type ModeId } from './plan';

interface Props {
  /** The words in the form. They are held outside it, so an open form outlives a change of tool. */
  draft: StudyItem;
  mode: ModeId;
  /** Counts the tries to study while the form is open. */
  held: number;
  /** False when the form was open before, and the student is somewhere else in the dialog. */
  focusOnOpen: boolean;
  onDraft: (item: StudyItem) => void;
  onDone: (item: StudyItem) => void;
  onCancel: () => void;
}

interface Field {
  label: string;
  value: string;
  put: (item: StudyItem, value: string) => StudyItem;
}

const swap = <T,>(list: readonly T[], at: number, change: Partial<T>): T[] => list.map((each, i) => (i === at ? { ...each, ...change } : each));

/** The texts of an item, each with how to put a new one in. */
function fieldsOf(item: StudyItem): Field[] {
  if (item.kind === 'term') {
    const card = item as TermItem;
    return [
      { label: 'Front', value: card.front, put: (now, front) => ({ ...now, front }) },
      { label: 'Back', value: card.back, put: (now, back) => ({ ...now, back }) },
    ];
  }
  if (item.kind === 'mcq') {
    const mcq = item as McqItem;
    return [
      { label: 'Question', value: mcq.stem, put: (now, stem) => ({ ...now, stem }) },
      ...mcq.choices.map((choice, i): Field => ({
        label: mcq.answer.includes(choice.id) ? 'Correct choice' : `Choice ${choice.id.toUpperCase()}`, value: choice.text,
        put: (now, text) => ({ ...now, choices: swap((now as McqItem).choices, i, { text }) }),
      })),
    ];
  }
  if (item.kind === 'cloze') return [{ label: 'Line, with each blank in [[ ]]', value: (item as ClozeItem).text, put: (now, text) => ({ ...now, text }) }];
  if (item.kind !== 'sort') return [];
  return (item as SortItem).groups.map((group, i): Field => ({
    label: `Group ${i + 1}`, value: group.name, put: (now, name) => ({ ...now, groups: swap((now as SortItem).groups, i, { name }) }),
  }));
}

/** Changes one item we filled in. Only the copy that is about to be studied changes, never the student's own set. */
export function ItemForm({ draft, mode, held, focusOnOpen, onDraft, onDone, onCancel }: Props) {
  const id = useId();
  // The turn makes it a new element each time, so the same problem twice is read out twice.
  const [{ turn, text: problem }, setSaid] = useState({ turn: 0, text: '' });
  const setProblem = (text: string) => setSaid((last) => ({ turn: last.turn + 1, text }));
  const form = useRef<HTMLFormElement>(null);
  const said = useRef<HTMLParagraphElement>(null);
  // It stands above the first field, which has focus by now, so it only has to come into view itself.
  // In braces: newer browsers return a promise from scrollIntoView, which React would take for a cleanup function.
  useEffect(() => {
    said.current?.scrollIntoView({ block: 'nearest' });
  }, [turn]);
  const focusFirst = () => form.current?.querySelector<HTMLElement>('input, textarea')?.focus();
  const heldBefore = useRef(held);
  useEffect(() => {
    if (held === heldBefore.current) return;
    setProblem('Finish or cancel this edit first.');
    focusFirst();
  }, [held]);
  const save = (event: FormEvent) => {
    event.preventDefault();
    const fault = faultOf(draft, mode);
    if (!fault) return onDone(draft);
    setProblem(fault.limit === undefined ? fault.reason : `${fault.reason} Limit: ${fault.limit}.`);
    focusFirst();
  };
  const describe = problem ? { 'aria-invalid': true, 'aria-describedby': `${id}-problem` } as const : {};
  return (
    <form ref={form} className="sa-form" onSubmit={save} noValidate>
      {problem ? <p key={turn} ref={said} id={`${id}-problem`} className="pq-error" role="alert">{problem}</p> : null}
      {fieldsOf(draft).map((field, i) => (
        <div key={i} className="pq-field">
          <label className="pq-label" htmlFor={`${id}-${i}`}>{field.label}</label>
          <textarea id={`${id}-${i}`} className="pq-input sa-text" rows={2} value={field.value} autoFocus={focusOnOpen && i === 0} {...describe} onChange={(event) => onDraft(field.put(draft, event.target.value))} />
        </div>
      ))}
      {draft.kind === 'sort' ? (draft as SortItem).entries.map((entry, i) => (
        <div key={entry.id} className="pq-field">
          <label className="pq-label" htmlFor={`${id}-e${i}`}>{entry.text}</label>
          <select id={`${id}-e${i}`} className="pq-input sa-select" value={entry.group} onChange={(event) => onDraft({ ...draft, entries: swap((draft as SortItem).entries, i, { group: event.target.value }) })}>
            {(draft as SortItem).groups.map((group) => <option key={group.id} value={group.id}>{group.name}</option>)}
          </select>
        </div>
      )) : null}
      <div className="sa-form-actions">
        <button type="button" className="pq-button pq-button-quiet" onClick={onCancel}>Cancel</button>
        <button type="submit" className="pq-button pq-button-primary">Done</button>
      </div>
    </form>
  );
}
