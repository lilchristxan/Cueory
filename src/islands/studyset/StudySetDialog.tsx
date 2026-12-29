import { useEffect, useId, useMemo, useRef, useState, type DragEvent, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { csvTemplate } from '../practicequiz/csv';
import { Icon } from '../practicequiz/icons';
import { exportFiles, type ExportFile } from '../../study-set/exporter';
import {
  editFields, isClean, problemWith, readSource, reportFor, sizeProblem, typeProblem, type Filled, type Report, type Row, type Source,
} from '../../study-set/importer';
import { previewOf, toolFor, type Mode, type Natives, type Preview } from '../../study-set/tools';
import type { StudyItem, StudySet } from '../../study-set/types';
import { CrashGuard } from './CrashGuard';
import '../../styles/study-set.css';

export type Tab = 'paste' | 'file' | 'export';

export interface StudySetDialogProps<M extends Mode> {
  mode: M;
  /** What the tool holds now: what is exported, and how much room is left. */
  current: Natives[M];
  tab?: Tab;
  /** A file that was already chosen. */
  source?: Source;
  /** The notebook a page without a course goes to. */
  courseId?: string;
  /** True for single-board tools when work is already open, so importing asks before replacing it. */
  hasExistingWork?: boolean;
  /** Adds the items to what is there. A returned message keeps the dialog open and is shown in it. */
  onImport: (added: Natives[M]) => string | void;
  onClose: () => void;
  /** Where focus goes when the control that opened the dialog is gone. */
  returnFocus?: { readonly current: HTMLElement | null };
}

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
const TABS: ReadonlyArray<[Tab, string]> = [['paste', 'Paste'], ['file', 'File'], ['export', 'Export']];
const SHOWN = 20;

const newInfo = () => ({
  id: `set-${typeof crypto.randomUUID === 'function' ? crypto.randomUUID() : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`}`,
  now: new Date().toISOString(),
});

function saveFile(filename: string, text: string, mime: string) {
  let url: string;
  try {
    url = URL.createObjectURL(new Blob([text], { type: mime }));
  } catch (error) {
    console.error(error);
    window.alert('The file could not be saved. Try again.');
    return;
  }
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

const UNREAD = 'That file could not be read.';

/** The text of a chosen file, or why it is not read. A failure is an answer too: no error boundary sees one here. */
export async function openFile(file: File, mode: Mode): Promise<{ source: Source } | { error: string }> {
  try {
    const problem = typeProblem(file.name, mode) ?? sizeProblem(file.name, file.size);
    return problem ? { error: problem } : { source: { name: file.name, text: await file.text() } };
  } catch (error) {
    console.error(error);
    return { error: UNREAD };
  }
}

/** The text of the tool's older file. */
export const olderText = <M extends Mode>(mode: M, native: Natives[M]): string => toolFor(mode).older?.(native).text ?? '';

/**
 * What to do with a chosen file outside the dialog: `ready` goes in just as it is written, `error` is the one reason it cannot,
 * and `review` means there is something to look at first, in the dialog.
 */
export function checkFile<M extends Mode>(source: Source, mode: M, courseId?: string): { ready: Natives[M] } | { error: string } | { review: true } {
  try {
    const read = readSource(source, mode, { ...newInfo(), ...(courseId ? { courseId } : {}) });
    if (!read.ok) return read.errors.length === 1 ? { error: read.errors[0]! } : { review: true };
    const report = reportFor(read, mode);
    return isClean(report) && report.carried.length > 0 ? { ready: toolFor(mode).fromSet(report.set) } : { review: true };
  } catch (error) {
    console.error(error);
    return { error: UNREAD };
  }
}

/** True below the phone breakpoint, which is read from tokens.css so the two cannot drift apart. */
function usePhone(): boolean {
  const [phone, setPhone] = useState(false);
  useEffect(() => {
    const breakpoint = getComputedStyle(document.documentElement).getPropertyValue('--breakpoint-mathphone').trim();
    if (!breakpoint) return;
    const query = window.matchMedia(`(width < ${breakpoint})`);
    const sync = () => setPhone(query.matches);
    sync();
    query.addEventListener('change', sync);
    return () => query.removeEventListener('change', sync);
  }, []);
  return phone;
}

/** Import and export for flashcards, the practice quiz, fill-in, the notebook, Label it and the diagram editor. Files never leave the browser. */
export function StudySetDialog<M extends Mode>(props: StudySetDialogProps<M>) {
  const defaultTab: Tab = props.source ? 'file' : props.tab ?? (toolFor(props.mode).jsonOnly ? 'file' : 'paste');
  // What the student gave the dialog outlives a failure, so that Try again has it.
  const held = useRef<Held>({ tab: defaultTab, pasted: '', picked: props.source ?? null, fileError: '', changes: noChanges(), unread: null, failures: 0 });
  const crash = () => {
    const now = { ...held.current, failures: held.current.failures + 1 };
    held.current = now;
    if (now.failures < 2) return undefined;
    // Twice in a row: what was given may be the cause, so it is shown again but not read, and never lost.
    const changed = now.changes.paste.size + now.changes.file.size > 0;
    // The Paste tab reads the chosen file while nothing is pasted there.
    const file = now.picked !== null && !(now.tab === 'paste' && now.pasted.trim());
    held.current = {
      ...now, changes: noChanges(),
      ...(file || toolFor(props.mode).jsonOnly ? { tab: 'file', picked: null, fileError: UNREAD } : { tab: 'paste', unread: now.pasted }),
    };
    return changed ? 'Your work is still here. Changes made in this window were cleared.' : undefined;
  };
  return <CrashGuard returnFocus={props.returnFocus} onCrash={crash} onClose={props.onClose}><Contents {...props} held={held} /></CrashGuard>;
}

type Changes = Record<'paste' | 'file', ReadonlyMap<string, StudyItem>>;
const noChanges = (): Changes => ({ paste: new Map(), file: new Map() });

interface Held {
  tab: Tab;
  pasted: string;
  picked: Source | null;
  /** Why the chosen file is not here. */
  fileError: string;
  changes: Changes;
  /** Pasted words that made the dialog fail twice. They are shown, and read only once they change. */
  unread: string | null;
  /** Failures in a row, since the student last gave it something new. */
  failures: number;
}

function Contents<M extends Mode>({ held, mode, current, courseId, hasExistingWork = false, onImport, onClose, returnFocus }: StudySetDialogProps<M> & { held: { current: Held } }) {
  const tool = toolFor(mode);
  const id = useId();
  const phone = usePhone();
  const box = useRef<HTMLDivElement>(null);
  const opener = useRef(document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement : null);
  const input = useRef<HTMLInputElement>(null);
  const chooseButton = useRef<HTMLButtonElement>(null);
  const report = useRef<HTMLDivElement>(null);
  const [info] = useState(newInfo);
  const [tab, setTab] = useState<Tab>(held.current.tab);
  // Kept apart, so a file that is refused never costs the student what they pasted.
  const [pasted, setPasted] = useState(held.current.pasted);
  const [picked, setPicked] = useState<Source | null>(held.current.picked);
  const [fileError, setFileError] = useState(held.current.fileError);
  const [addError, setAddError] = useState('');
  const [over, setOver] = useState(false);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [confirmReplace, setConfirmReplace] = useState(false);
  const visibleTabs = tool.jsonOnly ? TABS.filter(([name]) => name !== 'paste') : TABS;
  // Two sources can use the same ids, so each keeps its own changes.
  const [changes, setChanges] = useState<Changes>(held.current.changes);
  /** Each change is noted before it is drawn, because drawing it is what can fail. */
  const hold = (part: Partial<Held>) => Object.assign(held.current, part);
  const change = (next: Changes) => {
    hold({ changes: next });
    setChanges(next);
  };
  const unread = tab === 'paste' && pasted.trim() !== '' && pasted === held.current.unread;

  const [one, many] = tool.words;
  const words = (n: number) => `${n} ${n === 1 ? one : many}`;
  // The Paste tab shows what is typed there, or the chosen file while nothing is.
  const source = useMemo<Source | null>(() => (unread ? null : tab === 'paste' && pasted.trim() ? { name: null, text: pasted } : picked), [tab, pasted, picked, unread]);
  const from = source && source !== picked ? 'paste' : 'file';
  const edits = changes[from];
  const read = useMemo(
    () => (source ? readSource(source, mode, { ...info, ...(courseId ? { courseId } : {}) }) : null),
    [source, mode, info, courseId],
  );
  const room = tool.max === undefined || mode === 'fill-in' ? Infinity : Math.max(0, tool.max.items - tool.count(current));
  const found = useMemo(() => (read?.ok ? reportFor(read, mode, room) : null), [read, mode, room]);
  const set = useMemo<StudySet | null>(() => found && { ...found.set, items: found.set.items.map((item) => edits.get(item.id) ?? item) }, [found, edits]);
  const problems = useMemo(
    () => new Map(set ? [...edits].flatMap(([itemId, item]) => {
      const problem = problemWith(item, set, mode);
      return problem ? [[itemId, problem] as const] : [];
    }) : []),
    [edits, set, mode],
  );
  const count = found ? found.carried.length + found.filled.reduce((sum, { items }) => sum + items.length, 0) : 0;
  const canImport = count > 0 && problems.size === 0;
  const errors = unread ? ['This could not be read. Change it, or choose a file.'] : tab === 'file' && fileError ? [fileError] : read && !read.ok ? read.errors : [];
  const loaded = found !== null;

  useEffect(() => {
    const first = box.current?.querySelector<HTMLElement>('.ss-body textarea, .ss-body [data-list], .ss-body button');
    (first ?? box.current?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]'))?.focus();
    const from = opener.current;
    return () => {
      // The opener can be gone, or still there but in a closed drawer, and then it takes no focus.
      if (from?.isConnected) from.focus();
      if (document.activeElement !== from || !from) returnFocus?.current?.focus();
    };
    // Focus moves in once, when the dialog opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Choosing a file replaces the drop zone and its focused button with the report, and "Choose another file" swaps them back.
  const move = useRef<'report' | 'choose' | null>(null);
  useEffect(() => {
    if (move.current === 'choose') chooseButton.current?.focus();
    else if (move.current === 'report' && tab === 'file') (report.current?.querySelector<HTMLElement>('[data-list]') ?? report.current ?? chooseButton.current)?.focus();
    move.current = null;
  }, [picked, fileError, tab]);

  const pick = (next: Source | null, problem = '') => {
    hold({ picked: next, fileError: problem, failures: 0 });
    setPicked(next);
    change({ ...held.current.changes, file: new Map() });
    setFileError(problem);
    setAddError('');
    setSelectedIndex(0);
    setConfirmReplace(false);
  };
  const choose = async (file: File | undefined) => {
    if (!file) return;
    const opened = await openFile(file, mode);
    move.current = 'report';
    if ('error' in opened) pick(null, opened.error);
    else pick(opened.source);
  };
  const onDrop = (event: DragEvent) => {
    event.preventDefault();
    setOver(false);
    void choose(event.dataTransfer.files[0]);
  };

  const add = () => {
    if (!set || !canImport) return;
    if (tool.singleBoard && hasExistingWork && !confirmReplace) {
      setConfirmReplace(true);
      return;
    }
    const chosenSet: StudySet = tool.singleBoard && set.items.length > 1
      ? { ...set, items: [set.items[Math.min(selectedIndex, set.items.length - 1)]!] }
      : set;
    // A failure in a button is not a failure in drawing, so no error boundary sees it.
    let problem: string | void;
    try {
      problem = onImport(tool.fromSet(chosenSet));
    } catch (error) {
      console.error(error);
      problem = 'This could not be added. Try again.';
    }
    if (problem) setAddError(problem);
    else onClose();
  };

  // Listens on the document, not the dialog: a click on the backdrop drops focus to the page, and Escape and Tab must
  // still work from there.
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      // The break note, and the break ideas it opens, can be on top. They have their own keys.
      if (document.querySelector('dialog[open]') || document.activeElement?.closest('[data-glove-note]')) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        close.current();
        return;
      }
      if (event.key !== 'Tab') return;
      box.current?.closest('.ss-scrim')?.setAttribute('data-kbd', '');
      const stops = [...(box.current?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? [])].filter((el) => el.tabIndex >= 0 && el.offsetParent !== null);
      if (stops.length === 0) {
        event.preventDefault();
        return;
      }
      const at = document.activeElement as HTMLElement | null;
      const inside = at !== null && box.current?.contains(at) === true;
      const index = inside ? stops.indexOf(at) : -1;
      let next: HTMLElement | undefined;
      if (!inside) {
        next = event.shiftKey ? stops.at(-1) : stops[0];
      } else if (index >= 0) {
        next = stops[(index + (event.shiftKey ? -1 : 1) + stops.length) % stops.length];
      } else {
        // A report row may be focused programmatically with tabIndex=-1. Continue at its DOM position instead of
        // treating that in-dialog focus as if it had come from outside.
        const before = [...stops].reverse().find((stop) =>
          (stop.compareDocumentPosition(at) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0);
        const after = stops.find((stop) =>
          (at.compareDocumentPosition(stop) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0);
        next = event.shiftKey ? (before ?? stops.at(-1)) : (after ?? stops[0]);
      }
      event.preventDefault();
      next?.focus();
    };
    const onPointer = () => box.current?.closest('.ss-scrim')?.removeAttribute('data-kbd');
    document.addEventListener('keydown', onKey, true);
    document.addEventListener('pointerdown', onPointer, true);
    return () => {
      document.removeEventListener('keydown', onKey, true);
      document.removeEventListener('pointerdown', onPointer, true);
    };
  }, []);
  // The page behind has keys of its own.
  const onKeyDown = (event: ReactKeyboardEvent) => event.stopPropagation();
  const toTab = (next: Tab) => {
    setConfirmReplace(false);
    hold({ tab: next });
    setTab(next);
  };
  const onTabKey = (event: ReactKeyboardEvent) => {
    const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
    if (!step) return;
    event.preventDefault();
    const next = visibleTabs[(visibleTabs.findIndex(([name]) => name === tab) + step + visibleTabs.length) % visibleTabs.length]![0];
    toTab(next);
    document.getElementById(`${id}-tab-${next}`)?.focus();
  };

  const countText = mode === 'quiz' && found ? `${count} of ${count + notAdded(found)} ${many}` : words(count);
  const errorList = errors.length || addError ? (
    <div id={`${id}-errors`} className="ss-errors" role="alert">
      {[...errors, ...(addError ? [addError] : [])].slice(0, SHOWN).map((message, i) => <p key={i}>{message}</p>)}
      {errors.length > SHOWN ? <p>{errors.length - SHOWN} more problems.</p> : null}
    </div>
  ) : null;
  const result = found ? (
    <div ref={report} className="ss-report" tabIndex={-1}>
      <ReportView
        report={found}
        mode={mode}
        listLabel={tool.listLabel}
        edits={edits}
        problems={problems}
        onEdit={(item) => change({ ...held.current.changes, [from]: new Map(held.current.changes[from]).set(item.id, item) })}
      />
    </div>
  ) : null;

  return createPortal(
    <div className="ss-scrim" data-phone={phone ? '' : undefined}>
      <div ref={box} className="ss-dialog" role="dialog" aria-modal="true" aria-labelledby={`${id}-title`} tabIndex={-1} data-testid="study-set-dialog" onKeyDown={onKeyDown}>
        <div className="ss-head">
          <h2 id={`${id}-title`} className="ss-title">{tab === 'export' ? 'Export' : 'Import'} {tool.title}</h2>
          <button type="button" className="ss-icon-button" aria-label="Close" onClick={onClose}><Icon name="close" /></button>
        </div>
        <div className="ss-tabs" role="tablist" aria-label="Import or export">
          {visibleTabs.map(([name, label]) => (
            <button
              key={name}
              type="button"
              role="tab"
              id={`${id}-tab-${name}`}
              className="ss-tab"
              aria-selected={tab === name}
              aria-controls={`${id}-panel`}
              tabIndex={tab === name ? 0 : -1}
              onClick={() => toTab(name)}
              onKeyDown={onTabKey}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="ss-body" role="tabpanel" id={`${id}-panel`} aria-labelledby={`${id}-tab-${tab}`}>
          {/* In the page before it has words, so a screen reader hears them arrive. */}
          <p className="ss-count" role="status">{tab !== 'export' && found ? <span data-testid={tool.countId}>{countText}</span> : null}</p>
          {tab === 'paste' ? (
            <div className="ss-columns" data-one={result ? undefined : ''}>
              <div>
                <label htmlFor={`${id}-paste`} className="ss-label">{tool.pasteLabel}</label>
                <textarea id={`${id}-paste`} className="ss-input ss-paste" value={pasted} spellCheck={false} aria-describedby={errorList ? `${id}-errors` : undefined} onChange={(event) => { hold({ pasted: event.target.value, failures: 0 }); setPasted(event.target.value); change({ ...held.current.changes, paste: new Map() }); setAddError(''); }} />
                {errorList}
              </div>
              {result}
            </div>
          ) : null}
          {tab === 'file' ? (
            <div className="ss-file">
              {loaded ? (
                <>
                  <p className="ss-file-name"><Icon name="file" />{picked?.name}</p>
                  {errorList}
                  {tool.singleBoard && found && found.carried.length > 1 ? (
                    <div className="ss-field">
                      <label htmlFor={`${id}-pick`} className="ss-label">Choose which {one} to open</label>
                      <select
                        id={`${id}-pick`}
                        className="ss-input"
                        value={Math.min(selectedIndex, found.carried.length - 1)}
                        onChange={(event) => { setSelectedIndex(Number(event.target.value)); setConfirmReplace(false); }}
                      >
                        {found.carried.map((preview, idx) => (
                          // Every board of a set takes the set's title, so the number tells them apart.
                          <option key={idx} value={idx}>{`${idx + 1}. ${preview.text} (${preview.detail})`}</option>
                        ))}
                      </select>
                    </div>
                  ) : null}
                  {confirmReplace ? (
                    <div className="ss-errors" role="alert">
                      <p>Opening this will replace your current work. Choose Replace current work to continue.</p>
                    </div>
                  ) : null}
                  {result}
                  <button type="button" className="ss-link-button" onClick={() => { move.current = 'choose'; pick(null); }}>Choose another file</button>
                </>
              ) : (
                <>
                  <div className="ss-drop" data-over={over ? '' : undefined} onDragOver={(event) => { event.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={onDrop}>
                    <span className="ss-drop-icon"><Icon name="upload" size={36} /></span>
                    <p className="ss-drop-title">{phone ? 'Choose a file' : 'Drop a file here'}</p>
                    <div className="ss-drop-actions">
                      <button ref={chooseButton} type="button" className="ss-button" aria-describedby={errorList ? `${id}-errors` : undefined} onClick={() => input.current?.click()}><Icon name="file" />Choose file</button>
                      {mode === 'quiz' ? (
                        <button type="button" className="ss-link-button" onClick={() => saveFile('practice-quiz-template.csv', csvTemplate(), 'text/csv;charset=utf-8')}>
                          <Icon name="download" size={18} />Download template
                        </button>
                      ) : null}
                    </div>
                    <ul className="ss-types">{tool.fileTypes.map((type) => <li key={type}>{type}</li>)}</ul>
                  </div>
                  {errorList}
                </>
              )}
              <input
                ref={input}
                type="file"
                className="ss-file-input"
                accept={[...tool.fileTypes.map((type) => (type === '.cueory.json' ? '.json' : type)), 'application/json', 'text/csv', 'text/plain'].join(',')}
                tabIndex={-1}
                aria-label={tool.fileLabel}
                onChange={(event) => { void choose(event.target.files?.[0]); event.target.value = ''; }}
              />
            </div>
          ) : null}
          {tab === 'export' ? <ExportView files={exportFiles(mode, current, info)} /> : null}
        </div>
        <div className="ss-foot">
          <button type="button" className="ss-button" onClick={onClose}>{tab === 'export' ? 'Done' : 'Cancel'}</button>
          {tab === 'export' ? null : (
            <button type="button" className="ss-button" data-primary aria-disabled={canImport ? undefined : true} onClick={add}>
              {confirmReplace ? 'Replace current work' : `Import ${count === 0 ? many : tool.singleBoard ? words(1) : words(count)}`}
            </button>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}

const notAdded = (report: Report): number => report.refused.length + report.full.length + report.tooLong.length + report.unread.length;

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="ss-section">
      <h3>{title}</h3>
      {children}
    </section>
  );
}

function PreviewText({ preview }: { preview: Preview }) {
  return (
    <>
      <p className="ss-item-text">{preview.text}</p>
      {preview.detail ? <p className="ss-item-detail">{preview.detail}</p> : null}
      {preview.choices ? (
        <ul className="ss-choices">
          {preview.choices.map((choice, i) => (
            <li key={i} data-correct={choice.correct ? '' : undefined}>
              <span><span className="sr-only">{String.fromCharCode(65 + i)}: </span>{choice.text}</span>
              {choice.correct ? <span className="ss-correct"><Icon name="check" size={16} />Correct</span> : null}
            </li>
          ))}
        </ul>
      ) : null}
    </>
  );
}

/** How many rows of a list are drawn at a time. A set can have 2,000. */
const PART = 50;

/** The start of a long list, and a button for the next part of it. */
function Parts<T>({ items, list }: { items: readonly T[]; list: (shown: readonly T[]) => ReactNode }) {
  const [shown, setShown] = useState(PART);
  const box = useRef<HTMLDivElement>(null);
  const rest = items.length - shown;
  // The last part takes the button away with it, so focus goes on to the first row that is new.
  useEffect(() => {
    if (shown === PART || rest > 0) return;
    const row = box.current?.querySelectorAll<HTMLElement>(':scope > .ss-list > li')[shown - PART];
    if (!row) return;
    row.tabIndex = -1;
    row.focus();
    // Only when a part is added, never when the list itself changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shown]);
  return (
    <div ref={box}>
      {list(items.slice(0, shown))}
      {rest > 0 ? <button type="button" className="ss-link-button" onClick={() => setShown(shown + PART)}>Show {Math.min(rest, PART)} more</button> : null}
    </div>
  );
}

const Rows = ({ rows }: { rows: Row[] }) => <Parts items={rows} list={(shown) => <RowList rows={shown} />} />;

function RowList({ rows }: { rows: readonly Row[] }) {
  return (
    <ul className="ss-list">
      {rows.map((row, i) => (
        <li key={i}>
          {row.text ? <p className="ss-item-text">{row.text}</p> : null}
          <p className="ss-reason"><Icon name="close" size={16} />{row.reason}</p>
        </li>
      ))}
    </ul>
  );
}

const PLURAL: Record<Mode, readonly [string, string]> = {
  flashcards: ['a flashcard', 'flashcards'], quiz: ['a question', 'questions'], 'fill-in': ['a fill-in line', 'fill-in lines'], notebook: ['a page', 'pages'],
  'label-it': ['a Label it picture', 'Label it pictures'], diagram: ['a diagram', 'diagrams'],
};

interface ReportViewProps {
  report: Report;
  mode: Mode;
  listLabel: string;
  edits: ReadonlyMap<string, StudyItem>;
  problems: ReadonlyMap<string, string>;
  onEdit: (item: StudyItem) => void;
}

/** What carries over, what was filled in, and what cannot, with every item listed (section 3.5). */
function ReportView({ report, mode, listLabel, edits, problems, onEdit }: ReportViewProps) {
  const { carried, filled, refused, full, tooLong, unread, notes, left } = report;
  const [single, plural] = PLURAL[mode];
  const [one, many] = toolFor(mode).words;
  return (
    <>
      {notes.length ? <ul className="ss-notes">{notes.map((note, i) => <li key={i} className="ss-note">{note}</li>)}</ul> : null}
      {left.length ? <p className="ss-note">Not imported: {left.join(', ')}.</p> : null}
      {carried.length ? (
        <Section title={carried.length === 1 ? '1 item carries over' : `${carried.length} items carry over`}>
          <Parts items={carried} list={(shown) => (
            <ol className="ss-list" aria-label={listLabel} data-list tabIndex={0}>
              {shown.map((preview, i) => <li key={i}><PreviewText preview={preview} /></li>)}
            </ol>
          )} />
        </Section>
      ) : null}
      {filled.length ? (
        <Section title={filled.length === 1 ? '1 item was filled in (review it)' : `${filled.length} items were filled in (review them)`}>
          <Parts items={filled} list={(shown) => (
            <ol className="ss-list" aria-label="Filled in" data-list tabIndex={0}>
              {shown.map((entry) => <FilledEntry key={entry.sourceId} entry={entry} edits={edits} problems={problems} onEdit={onEdit} />)}
            </ol>
          )} />
        </Section>
      ) : null}
      {refused.length ? (
        <Section title={refused.length === 1 ? `1 item cannot become ${single}` : `${refused.length} items cannot become ${plural}`}><Rows rows={refused} /></Section>
      ) : null}
      {full.length ? <Section title={full.length === 1 ? `1 ${one} does not fit` : `${full.length} ${many} do not fit`}><Rows rows={full} /></Section> : null}
      {tooLong.length ? <Section title={tooLong.length === 1 ? '1 item is too long' : `${tooLong.length} items are too long`}><Rows rows={tooLong} /></Section> : null}
      {unread.length ? <Section title={unread.length === 1 ? '1 item could not be read' : `${unread.length} items could not be read`}><Rows rows={unread} /></Section> : null}
    </>
  );
}

function FilledEntry({ entry, edits, problems, onEdit }: { entry: Filled } & Pick<ReportViewProps, 'edits' | 'problems' | 'onEdit'>) {
  return (
    <li>
      {entry.items.map((original) => <FilledItem key={original.id} item={edits.get(original.id) ?? original} problem={problems.get(original.id)} onEdit={onEdit} />)}
      <p className="ss-reason">{entry.reason}</p>
    </li>
  );
}

function FilledItem({ item, problem, onEdit }: { item: StudyItem; problem: string | undefined; onEdit: (item: StudyItem) => void }) {
  const [editing, setEditing] = useState(false);
  const id = useId();
  const preview = previewOf(item);
  return (
    <div className="ss-filled">
      <div>
        {editing ? editFields(item).map((field, i) => (
          <div key={i} className="ss-field">
            <label htmlFor={`${id}-${i}`} className="ss-label">{field.label}</label>
            <textarea id={`${id}-${i}`} className="ss-input" rows={2} value={field.value} aria-describedby={problem ? `${id}-problem` : undefined} onChange={(event) => onEdit(field.set(event.target.value))} />
          </div>
        )) : <PreviewText preview={preview} />}
        {problem ? <p id={`${id}-problem`} className="ss-reason" role="alert"><Icon name="close" size={16} />{problem}</p> : null}
      </div>
      <button type="button" className="ss-link-button" aria-label={`${editing ? 'Done' : 'Edit'}: ${preview.text}`} aria-expanded={editing} onClick={() => setEditing(!editing)}>
        {editing ? 'Done' : 'Edit'}
      </button>
    </div>
  );
}

/** Every file that can be saved, the complete one first, each with what it leaves out. */
function ExportView({ files }: { files: ExportFile[] }) {
  return (
    <ul className="ss-exports">
      {files.map((file) => (
        <li key={file.id}>
          <div>
            <h3>{file.name}</h3>
            {(file.blocked.length ? file.blocked : file.left).slice(0, SHOWN).map((line, i) => <p key={i} className="ss-note">{line}</p>)}
            {file.blocked.length > SHOWN ? <p className="ss-note">{file.blocked.length - SHOWN} more problems.</p> : null}
          </div>
          <button
            type="button"
            className="ss-button"
            data-primary={file.id === 'json' ? '' : undefined}
            aria-disabled={file.blocked.length ? true : undefined}
            onClick={() => file.blocked.length === 0 && saveFile(file.filename, file.text, file.mime)}
          >
            <Icon name="download" />{file.id === 'json' ? 'Save as JSON' : `Save ${file.name}`}
          </button>
        </li>
      ))}
    </ul>
  );
}
