import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { blanksOf, blurKeepsEditorOpen, serializeLine, type Line } from './model';
import { BlankPopover } from './BlankPopover';
import { Icon } from './icons';
import { textWords } from './selection';

export interface KeyboardRange { anchor: number; focus: number }

interface Props {
  index: number;
  line: Line;
  editing: boolean;
  focusEdit: boolean;
  keyboard: KeyboardRange | null;
  /** Position of the blank whose popover is open, in the line's segments. */
  openBlank: number | null;
  onStartEdit: (id: string) => void;
  /** `how` is what ended the writing: Enter (next), Escape, or focus leaving the box (blur). */
  onCommit: (id: string, raw: string, how: 'next' | 'escape' | 'blur', toOwnRow?: boolean) => boolean;
  /** The open editor's current text, on every change, and '' once the editor closes. */
  onDraft?: (value: string) => void;
  onDelete: (id: string) => void;
  onOpenBlank: (id: string, segIndex: number | null) => void;
  onKeyboard: (id: string, range: KeyboardRange | null) => void;
  onMake: () => void;
  onRemoveBlank: (id: string, segIndex: number) => void;
  onAddAlt: (id: string, segIndex: number, value: string) => void;
  onRemoveAlt: (id: string, segIndex: number, alt: string) => void;
}

interface Piece { key: string; start: number; text: string; marked: boolean }

/** A text run cut into plain and keyboard-selected parts. */
function pieces(text: string, at: number, mark: [number, number] | null, seg: number): Piece[] {
  const end = at + text.length;
  if (!mark || mark[1] <= at || mark[0] >= end) return [{ key: `t${seg}`, start: at, text, marked: false }];
  const from = Math.max(mark[0], at) - at;
  const to = Math.min(mark[1], end) - at;
  const parts: Piece[] = [];
  if (from > 0) parts.push({ key: `t${seg}a`, start: at, text: text.slice(0, from), marked: false });
  parts.push({ key: `t${seg}b`, start: at + from, text: text.slice(from, to), marked: true });
  if (to < text.length) parts.push({ key: `t${seg}c`, start: at + to, text: text.slice(to), marked: false });
  return parts;
}

export function LineRow(props: Props) {
  const { index, line, editing, keyboard } = props;
  const number = index + 1;
  const words = textWords(line);
  const mark: [number, number] | null = keyboard && words[keyboard.anchor] && words[keyboard.focus]
    ? [Math.min(words[keyboard.anchor]!.start, words[keyboard.focus]!.start), Math.max(words[keyboard.anchor]!.end, words[keyboard.focus]!.end)]
    : null;

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.target !== event.currentTarget) return;
    if (event.key === 'Enter') {
      event.preventDefault();
      if (mark) props.onMake();
      else props.onStartEdit(line.id);
      return;
    }
    if (event.key === 'Escape') {
      if (keyboard) {
        event.preventDefault();
        props.onKeyboard(line.id, null);
      }
      return;
    }
    if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
    if (!words.length) return;
    event.preventDefault();
    const step = event.key === 'ArrowRight' ? 1 : -1;
    const from = keyboard ? keyboard.focus : step === 1 ? -1 : words.length;
    const to = Math.max(0, Math.min(words.length - 1, from + step));
    props.onKeyboard(line.id, event.shiftKey && keyboard ? { anchor: keyboard.anchor, focus: to } : { anchor: to, focus: to });
  };

  let at = 0;
  const content = line.segs.map((seg, i) => {
    const start = at;
    if (seg.kind === 'text') {
      at += seg.text.length;
      return pieces(seg.text, start, mark, i).map((piece) => (
        <span key={piece.key} data-start={piece.start} className={piece.marked ? 'fi-mark' : undefined}>{piece.text}</span>
      ));
    }
    at += seg.word.length;
    const open = props.openBlank === i;
    return (
      <span key={`b${i}`} className="fi-chip-wrap" data-start={start} data-end={at}>
        <button
          type="button"
          className="fi-chip"
          data-open={open ? '' : undefined}
          aria-label={`Blank: ${seg.word}. Edit blank`}
          aria-haspopup="dialog"
          aria-expanded={open}
          onClick={() => props.onOpenBlank(line.id, open ? null : i)}
          onKeyDown={(event) => {
            if (event.key === 'Delete' || event.key === 'Backspace') {
              event.preventDefault();
              props.onRemoveBlank(line.id, i);
            }
          }}
        >
          <span aria-hidden="true" className="fi-bracket">[</span>
          <span className="fi-chip-word">{seg.word}</span>
          <span aria-hidden="true" className="fi-bracket">]</span>
        </button>
        {open ? (
          <BlankPopover
            blank={seg}
            onClose={() => props.onOpenBlank(line.id, null)}
            onAdd={(value) => props.onAddAlt(line.id, i, value)}
            onRemoveAlt={(alt) => props.onRemoveAlt(line.id, i, alt)}
            onRemove={() => props.onRemoveBlank(line.id, i)}
          />
        ) : null}
      </span>
    );
  });

  return (
    <div className="fi-row" data-editing={editing ? '' : undefined}>
      <span className="fi-num" aria-hidden="true">{number}</span>
      {editing ? (
        <LineEditor key={`${line.id}-edit`} number={number} initial={serializeLine(line)} focus={props.focusEdit} onCommit={(raw, how, toOwnRow) => props.onCommit(line.id, raw, how, toOwnRow)} onDraft={props.onDraft} />
      ) : (
        <div className="fi-text" data-line={line.id} role="group" aria-label={`Line ${number}`} tabIndex={0} onKeyDown={onKeyDown}>
          {content}
        </div>
      )}
      {!editing ? (
        <button key="edit" type="button" className="fi-icon-button fi-soft" aria-label={`Edit line ${number}`} onClick={() => props.onStartEdit(line.id)}>
          <Icon name="edit" />
        </button>
      ) : null}
      <button key="delete" type="button" className="fi-icon-button fi-soft" aria-label={`Delete line ${number}`} onClick={() => props.onDelete(line.id)}>
        <Icon name="trash" />
      </button>
    </div>
  );
}

function LineEditor({ number, initial, focus, onCommit, onDraft }: { number: number; initial: string; focus: boolean; onCommit: (raw: string, how: 'next' | 'escape' | 'blur', toOwnRow?: boolean) => boolean | void; onDraft?: (value: string) => void }) {
  const [value, setValue] = useState(initial);
  const box = useRef<HTMLTextAreaElement>(null);
  const done = useRef(false);
  const draft = useRef(onDraft);
  draft.current = onDraft;
  // The text typed here is not in the set until it commits, so the page reports it for the leave-page warning.
  useEffect(() => {
    draft.current?.(value);
  }, [value]);
  useEffect(() => () => draft.current?.(''), []);
  useEffect(() => {
    if (!focus || !box.current) return;
    box.current.focus();
    const end = box.current.value.length;
    box.current.setSelectionRange(end, end);
  }, [focus]);
  /** `toOwnRow`: focus left for a control in this line's own row, which goes too if the line is removed. */
  const finish = (how: 'next' | 'escape' | 'blur', toOwnRow = false) => {
    if (done.current) return;
    // Tabbing out of a new empty line leaves it where it is, so focus is never lost with it; Enter or Escape on an empty line
    // removes it, and so does a blur after an existing line was cleared, so the clearing is never undone.
    if (how === 'blur' && blurKeepsEditorOpen(initial, value)) return;
    // Set before committing so a blur during unmount cannot commit twice; reset when the line is rejected (too long) so it stays editable.
    done.current = true;
    if (onCommit(value, how, toOwnRow) === false) done.current = false;
  };
  return (
    <div className="fi-grow" data-value={`${value} `}>
      <textarea
        ref={box}
        className="fi-line-input"
        rows={1}
        value={value}
        aria-label={`Line ${number}`}
        onChange={(event) => setValue(event.target.value)}
        onBlur={(event) => finish('blur', Boolean(event.relatedTarget && event.currentTarget.closest('.fi-row')?.contains(event.relatedTarget as Node)))}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && !event.shiftKey) {
            event.preventDefault();
            finish('next');
          } else if (event.key === 'Escape') {
            event.preventDefault();
            finish('escape');
          }
        }}
      />
    </div>
  );
}

export const lineHasBlank = (line: Line): boolean => blanksOf(line).length > 0;
