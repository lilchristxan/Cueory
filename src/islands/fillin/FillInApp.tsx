import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toCsv } from './csv';
import { Icon } from './icons';
import { LineRow, type KeyboardRange } from './LineRow';
import { MoreMenu } from './MoreMenu';
import {
  addAlt, appendImport, applyEdit, blanksOf, flatText, hasText, hasUnsavedWork, markableRange, markRange, newId, practiceLines, removeAlt, serializeLine, unmarkBlank, type Line,
} from './model';
import { Practice } from './Practice';
import { PrintDialog } from './PrintDialog';
import { readNativeSelection, textWords } from './selection';
import { ShortcutsDialog } from './ShortcutsDialog';
import { fillInStore } from './store';
import { TopBar } from './TopBar';
import { useStudyAs } from '../study-as/useStudyAs';
import { useAnnounce } from '../studyset/useAnnounce';
import { LOAD_FAILED, useStudySetDialog } from '../studyset/useStudySetDialog';
import { getSupabase } from '../supabaseclient';
import { needsGuard } from '../../study-set/older/cells';

interface Props {
  /** Where the Sign in to save button goes. */
  signInHref: string;
  /** Staging, previews and test builds only: ?preview=1 acts as a signed-in student, to check the signed-in buttons. */
  previewAllowed: boolean;
}

type Access = 'checking' | 'signedOut' | 'signedIn' | 'preview';

interface Selection { lineId: string; start: number; end: number; keyboard: KeyboardRange | null }

const MAX_LINES = 300;
const MAX_LINE = 500;

/** True on a phone. The breakpoint is read from the --fi-phone-max token, so it lives in tokens.css only. */
function usePhone(): boolean {
  const [phone, setPhone] = useState(false);
  useEffect(() => {
    const max = getComputedStyle(document.documentElement).getPropertyValue('--fi-phone-max').trim() || '0';
    const list = window.matchMedia(`(max-width: ${max})`);
    const update = () => setPhone(list.matches);
    update();
    list.addEventListener('change', update);
    return () => list.removeEventListener('change', update);
  }, []);
  return phone;
}

const emptyLine = (): Line => ({ id: newId(), segs: [] });

export default function FillInApp({ signInHref, previewAllowed }: Props) {
  const phone = usePhone();
  const [access, setAccess] = useState<Access>('checking');
  const [title, setTitle] = useState('');
  const [lines, setLines] = useState<Line[]>(() => [emptyLine()]);
  const [editingId, setEditingId] = useState<string | null>(() => null);
  const [focusId, setFocusId] = useState<string | null>(null);
  const [sel, setSel] = useState<Selection | null>(null);
  const [blank, setBlank] = useState<{ lineId: string; seg: number } | null>(null);
  const [view, setView] = useState<'edit' | 'practise'>('edit');
  const [printOpen, setPrintOpen] = useState(false);
  const [printReturn, setPrintReturn] = useState<HTMLElement | null>(null);
  const [keysOpen, setKeysOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [message, setMessage] = useAnnounce();
  const [error, setError] = useState('');
  const errorBox = useRef<HTMLParagraphElement>(null);
  const [editError, setEditError] = useState('');
  /** The text in the open line editor, which reaches `lines` only when the editor commits. */
  const draft = useRef('');
  /** True while the open line editor holds text it could not commit (too long, or too many lines), until it commits or closes. */
  const rejected = useRef(false);
  const addButton = useRef<HTMLButtonElement>(null);
  const file = useRef<HTMLInputElement>(null);
  /** The menu's own button, which an entry hands over when it is chosen. */
  const menuButton = useRef<HTMLElement | null>(null);
  const studyAs = useStudyAs(phone, menuButton, view === 'edit', () => (editorHeld() ? null : { tool: 'fill-in', fillIn: { title, lines } }));

  // The first, empty line starts in writing mode (without taking focus on load).
  useEffect(() => {
    setEditingId((current) => current ?? lines[0]?.id ?? null);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    let live = true;
    if (previewAllowed && new URLSearchParams(window.location.search).get('preview') === '1') {
      setAccess('preview');
      return;
    }
    getSupabase()
      .then(async (client) => {
        if (!client) return false;
        const { data } = await client.auth.getSession();
        return Boolean(data.session);
      })
      .catch(() => false)
      .then((signedIn) => {
        if (live) setAccess(signedIn ? 'signedIn' : 'signedOut');
      });
    return () => {
      live = false;
    };
  }, [previewAllowed]);

  // What a student selects with the mouse or by touch.
  useEffect(() => {
    const change = () => {
      const native = readNativeSelection();
      if (native) setSel({ ...native, keyboard: null });
      else setSel((previous) => (previous && previous.keyboard === null ? null : previous));
    };
    document.addEventListener('selectionchange', change);
    return () => document.removeEventListener('selectionchange', change);
  }, []);

  // Nothing is kept yet, so leaving a page with writing on it asks first.
  useEffect(() => {
    if (fillInStore.persists) return;
    const warn = (event: BeforeUnloadEvent) => {
      if (!hasUnsavedWork(lines, draft.current)) return;
      event.preventDefault();
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [lines]);

  /**
   * Adds lines after the ones that are there. The whole import goes in or none of it: a line or a set over the limit is refused,
   * with the reason returned, rather than cut off with writing lost. A line the student is writing at that moment stays open and
   * keeps its place, because a file can take a while to load.
   */
  const addLines = (added: { title: string; lines: Line[] }): string | undefined => {
    const writing = Boolean(draft.current.trim() || document.activeElement?.matches('.fi-line-input'));
    const openId = writing ? editingId : null;
    const result = appendImport(lines, added.lines, { maxLines: MAX_LINES, maxLine: MAX_LINE }, openId);
    if (!result.ok) {
      return result.reason === 'line'
        ? `That file has a line longer than ${MAX_LINE} characters, the most a line can have.`
        : result.room === 0
        ? `The set already has ${MAX_LINES} lines, the most a set can hold.`
        : `That file has ${added.lines.length} lines, but the set only has room for ${result.room} more.`;
    }
    setLines(result.lines);
    if (!title.trim()) setTitle(added.title);
    if (!openId) setEditingId(null);
    setMessage(`${result.added} ${result.added === 1 ? 'line' : 'lines'} added`);
    return undefined;
  };

  const importer = useStudySetDialog('fill-in', { current: { title, lines }, onImport: addLines }, view === 'edit');

  // The import message sits above the lines, so a student who has scrolled down a long set is brought to it.
  useEffect(() => {
    if (error) errorBox.current?.scrollIntoView({ block: 'nearest' });
  }, [error]);

  const signedIn = access === 'signedIn' || access === 'preview';
  const studyLines = useMemo(() => practiceLines(lines), [lines]);
  const selectedLine = sel ? lines.find((line) => line.id === sel.lineId) : undefined;
  const range = sel && selectedLine ? markableRange(selectedLine, sel.start, sel.end) : null;
  const selectedText = range && selectedLine ? flatText(selectedLine).slice(range[0], range[1]) : '';

  const clearSelection = useCallback(() => {
    setSel(null);
    window.getSelection()?.removeAllRanges();
  }, []);

  const update = (id: string, change: (line: Line) => Line) => setLines((previous) => previous.map((line) => (line.id === id ? change(line) : line)));

  /**
   * After the render that unmounted the control that had focus, puts focus on `target`, but only while focus is still lost (on
   * the page itself). A student who already moved on, such as a keyboard student who went straight to a line and is selecting
   * words with the arrow keys, keeps their place: a late frame (a slow phone) must never pull focus away from them. Words
   * selected by touch since then count too: they move no focus, and focusing anything else makes the browser drop them.
   */
  const focusIfLost = (target: () => HTMLElement | null | undefined) => {
    const hadSelection = readNativeSelection() !== null;
    requestAnimationFrame(() => {
      const active = document.activeElement;
      if (active && active !== document.body && active.isConnected) return;
      if (!hadSelection && readNativeSelection()) return;
      target()?.focus();
    });
  };

  /** Focuses a line, after the render that may have unmounted the control that had focus. */
  const focusLine = (id: string) => focusIfLost(() => document.querySelector<HTMLElement>(`[data-line="${id}"]`) ?? addButton.current);

  /** True when focus is in the phone's selection bar, which goes away once nothing is selected. */
  const inSelectionBar = (): boolean => Boolean(document.activeElement?.closest('.fi-selection-bar'));

  const make = useCallback(() => {
    if (!sel || !selectedLine || !range) return;
    const made = markRange(selectedLine, sel.start, sel.end);
    const fromBar = inSelectionBar();
    setLines((previous) => previous.map((line) => (line.id === made.id ? made : line)));
    setMessage(`Blank made: ${selectedText}`);
    clearSelection();
    // On a phone the Make blank button goes with the selection bar, so focus moves to the line that now has the blank.
    if (fromBar) focusLine(made.id);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sel, selectedLine, range, selectedText, clearSelection]);

  /** The phone's Clear selection button goes with the bar it sits in, so focus goes back to the line. */
  const clearFromBar = () => {
    const id = sel?.lineId;
    clearSelection();
    if (id) focusLine(id);
  };

  /**
   * True when the open editor holds rejected text, which closing it would lose. Focus goes back to it, and the action that
   * would close it (another line, Add line, Import, Study) does nothing, so the student can shorten the text first.
   */
  const editorHeld = (): boolean => {
    if (!rejected.current || editingId === null) return false;
    document.querySelector<HTMLTextAreaElement>('[data-fi-root] .fi-line-input')?.focus();
    return true;
  };

  /** The editor as it is now, for an import that waited for its file to be read. */
  const latest = useRef({ editorHeld });
  latest.current = { editorHeld };

  const startEdit = (id: string) => {
    if (id !== editingId && editorHeld()) return;
    clearSelection();
    setBlank(null);
    setEditingId(id);
    setFocusId(id);
  };

  const addLine = () => {
    if (editorHeld()) return;
    const line = emptyLine();
    clearSelection();
    setLines((previous) => (previous.length >= MAX_LINES ? previous : [...previous, line]));
    setEditingId(line.id);
    setFocusId(line.id);
  };

  /**
   * Returns false when the text is rejected (a line too long, or more lines than the set has room for), so the editor stays open
   * with nothing lost. `how` says what ended the writing: Escape hands focus back to the line (or to Add line when the empty line
   * was removed), so a keyboard student keeps their place; a blur leaves focus where it went, unless it went to a control in the
   * line's own row (its Delete button) and the cleared line is removed with it: then focus goes to Add line.
   */
  const commit = (id: string, raw: string, how: 'next' | 'escape' | 'blur', toOwnRow = false): boolean => {
    const next = how === 'next';
    const result = applyEdit(lines, id, raw, { maxLines: MAX_LINES, maxLine: MAX_LINE, next });
    rejected.current = !result.ok;
    if (!result.ok) {
      setEditError(result.reason === 'line' ? `A line can have at most ${MAX_LINE} characters.` : `A set can have at most ${MAX_LINES} lines.`);
      return false;
    }
    const { follow } = result;
    setEditError('');
    setLines(result.lines);
    setEditingId(follow ? follow.id : null);
    setFocusId(follow ? follow.id : null);
    if (!follow && next) focusIfLost(() => addButton.current);
    if (how === 'blur' && toOwnRow && !result.lines.some((line) => line.id === id)) focusIfLost(() => addButton.current);
    if (how === 'escape') focusLine(id);
    return true;
  };

  const remove = (id: string) => {
    setLines((previous) => previous.filter((line) => line.id !== id));
    if (sel?.lineId === id) clearSelection();
    if (blank?.lineId === id) setBlank(null);
    if (editingId === id) {
      setEditingId(null);
      setEditError('');
      rejected.current = false;
    }
    focusIfLost(() => addButton.current);
  };

  const onKeyboard = (id: string, keyboard: KeyboardRange | null) => {
    const line = lines.find((each) => each.id === id);
    const words = line ? textWords(line) : [];
    if (!line || !keyboard || !words[keyboard.anchor] || !words[keyboard.focus]) {
      setSel(null);
      return;
    }
    window.getSelection()?.removeAllRanges();
    const a = words[keyboard.anchor]!;
    const f = words[keyboard.focus]!;
    setSel({ lineId: id, start: Math.min(a.start, f.start), end: Math.max(a.end, f.end), keyboard });
  };

  const removeBlank = (id: string, seg: number) => {
    update(id, (line) => unmarkBlank(line, seg));
    setBlank(null);
    focusIfLost(() => document.querySelector<HTMLElement>(`[data-line="${id}"]`));
  };

  const study = () => {
    if (!studyLines.length || editorHeld()) return;
    clearSelection();
    setBlank(null);
    setView('practise');
  };

  const openStudyAs = (returnTo: HTMLElement | null) => {
    if (editorHeld()) return;
    menuButton.current = returnTo;
    studyAs.open();
  };

  const save = async (andStudy: boolean) => {
    await fillInStore.save(title, lines);
    if (andStudy) study();
  };

  const download = async () => {
    const filled = lines.filter(hasText);
    const text = filled.some((line) => needsGuard(serializeLine(line))) ? await importer.older() : `\uFEFF${toCsv(filled)}`;
    if (text === null) return;
    const blob = new Blob([text], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    const name = title.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'fill-in';
    link.href = url;
    link.download = `${name}.csv`;
    document.body.append(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  /** A file that goes in just as it is written is added at once. Anything else opens the dialog, which says what will happen. */
  const importFile = async (chosen: File | undefined) => {
    if (!chosen || editorHeld()) return;
    // Cleared before the file is read, so the same message a second time is read out again.
    setError('');
    setMessage('');
    const reader = await importer.load();
    if (!reader) return setError(LOAD_FAILED);
    const opened = await reader.openFile(chosen, 'fill-in');
    if ('error' in opened) return setError(opened.error);
    if (latest.current.editorHeld()) return;
    if (!opened.source.text.replace(/^\uFEFF/, '').trim()) return setError('That file has no lines.');
    const checked = reader.checkFile(opened.source, 'fill-in');
    if ('error' in checked) setError(checked.error);
    else if ('ready' in checked) {
      // Another file may have failed meanwhile, so a file that goes in does not clear its message.
      const problem = importer.add(checked.ready);
      if (problem) setError(problem);
    } else importer.open({ source: opened.source });
  };

  /**
   * Back to editing and Close unmount the control that had focus, so focus moves to the button that started practice (Study, or
   * Save and study) and a keyboard or screen reader student carries on from where they left the editor.
   */
  const closePractice = () => {
    setView('edit');
    focusIfLost(() => document.querySelector<HTMLElement>('[data-fi-root] [data-fi-study]') ?? addButton.current);
  };

  const menu = (
    <MoreMenu
      open={menuOpen}
      onToggle={() => setMenuOpen(!menuOpen)}
      onClose={() => setMenuOpen(false)}
      trigger={<Icon name="dots" />}
      entries={[
        { id: 'print', label: 'Print', icon: <Icon name="print" />, onSelect: (returnTo) => { setPrintReturn(returnTo); setPrintOpen(true); } },
        { id: 'export', label: 'Export CSV', icon: <Icon name="download" />, onSelect: () => void download() },
        { id: 'export-set', label: 'Export study set', icon: <Icon name="download" />, onSelect: () => { if (!editorHeld()) importer.open({ tab: 'export' }); } },
        ...(lines.some(hasText) ? [{ id: 'study-as', label: 'Study this set as…', icon: <Icon name="blank" />, onSelect: openStudyAs }] : []),
        { id: 'import', label: 'Import CSV or study set', icon: <Icon name="upload" />, onSelect: () => { if (!editorHeld()) file.current?.click(); } },
      ]}
    />
  );

  const actions = (className: string) =>
    access === 'checking' ? null : signedIn ? (
      <>
        <button type="button" className={`fi-button fi-button-quiet ${className}`} onClick={() => void save(false)}>Save</button>
        <button type="button" className="fi-button fi-button-primary fi-button-wide fi-grow-button" data-fi-study aria-disabled={studyLines.length ? undefined : 'true'} onClick={() => void save(true)}>Save and study</button>
      </>
    ) : (
      <>
        <button type="button" className={`fi-button fi-button-quiet ${className}`} data-fi-study aria-disabled={studyLines.length ? undefined : 'true'} onClick={study}>Study</button>
        <a className="fi-button fi-button-primary fi-button-wide fi-grow-button" href={signInHref}>Sign in to save</a>
      </>
    );

  const dialogs = (
    <>
      {printOpen ? <PrintDialog title={title} lines={lines.filter(hasText)} onClose={() => setPrintOpen(false)} returnFocus={printReturn} /> : null}
      {keysOpen ? <ShortcutsDialog onClose={() => setKeysOpen(false)} /> : null}
      {importer.node}
      <input ref={file} className="fi-file" type="file" accept=".json,.csv,.tsv,.txt,application/json,text/csv,text/plain" tabIndex={-1} aria-label="Import CSV file" onChange={(event) => { void importFile(event.target.files?.[0]); event.target.value = ''; }} />
      <p className="sr-only" role="status">{message}</p>
    </>
  );

  if (view === 'practise') {
    return (
      <div className="fi-app" data-fi-root data-phone={phone ? '' : undefined}>
        <Practice title={title.trim() || 'New fill-in'} lines={studyLines} onExit={closePractice} onPrint={() => { setPrintReturn(null); setPrintOpen(true); }} />
        {dialogs}
      </div>
    );
  }

  const canMake = Boolean(range);
  const makeButton = (
    <button
      type="button"
      className={`fi-button ${canMake ? 'fi-button-primary' : 'fi-button-quiet'}`}
      aria-disabled={canMake ? undefined : 'true'}
      data-keep-selection
      onMouseDown={(event) => event.preventDefault()}
      onClick={make}
    >
      <Icon name="blank" />Make blank
    </button>
  );

  return (
    <>
    <div
      className="fi-app"
      hidden={studyAs.studying}
      data-fi-root
      data-phone={phone ? '' : undefined}
      aria-busy={access === 'checking' ? 'true' : undefined}
      onKeyDown={(event) => {
        if (event.altKey && event.code === 'KeyB' && canMake) {
          event.preventDefault();
          make();
        }
      }}
    >
      <TopBar
        back={{ label: 'Back to study', href: '/learn' }}
        crumb="New fill-in"
        right={
          <>
            <button type="button" className="fi-icon-button" aria-label="Keyboard shortcuts" onClick={() => setKeysOpen(true)}><Icon name="keyboard" /></button>
            {!phone ? actions('') : null}
            {menu}
          </>
        }
      />
      <div className="fi-scroll">
        <main className="fi-body">
          <h1 className="sr-only">Fill-in</h1>
          <div className="fi-title-field">
            <label className="fi-label" htmlFor="fi-title">Title</label>
            <input id="fi-title" className="fi-input fi-title" value={title} maxLength={120} autoComplete="off" onChange={(event) => setTitle(event.target.value)} />
          </div>
          {error ? <p ref={errorBox} className="fi-error" role="alert">{error}</p> : null}
          {editError ? <p className="fi-error" role="alert">{editError}</p> : null}
          <div className="fi-lines">
            {!phone ? <div className="fi-toolbar">{makeButton}</div> : null}
            <div className="fi-rows">
              {lines.map((line, index) => (
                <LineRow
                  key={line.id}
                  index={index}
                  line={line}
                  editing={editingId === line.id}
                  focusEdit={focusId === line.id}
                  keyboard={sel && sel.lineId === line.id ? sel.keyboard : null}
                  openBlank={blank && blank.lineId === line.id ? blank.seg : null}
                  onStartEdit={startEdit}
                  onCommit={commit}
                  onDraft={(value) => { draft.current = value; }}
                  onDelete={remove}
                  onOpenBlank={(id, seg) => setBlank(seg === null ? null : { lineId: id, seg })}
                  onKeyboard={onKeyboard}
                  onMake={make}
                  onRemoveBlank={removeBlank}
                  onAddAlt={(id, seg, value) => update(id, (each) => addAlt(each, seg, value))}
                  onRemoveAlt={(id, seg, alt) => update(id, (each) => removeAlt(each, seg, alt))}
                />
              ))}
            </div>
          </div>
          <button ref={addButton} type="button" className="fi-add" onClick={addLine}><Icon name="plus" />Add line</button>
        </main>
      </div>
      {phone ? (
        <div className="fi-bottom">
          {sel && range ? (
            <div className="fi-selection-bar" data-keep-selection>
              <span className="fi-selection-text"><span className="fi-mark">{selectedText}</span></span>
              <button type="button" className="fi-icon-button fi-outlined" aria-label="Clear selection" onClick={clearFromBar}><Icon name="close" /></button>
              {makeButton}
            </div>
          ) : null}
          <div className="fi-actions-bar">{actions('fi-actions-save')}</div>
        </div>
      ) : null}
      {dialogs}
    </div>
    {studyAs.screen}
    </>
  );
}

export const blankTotal = (lines: Line[]): number => lines.reduce((sum, line) => sum + blanksOf(line).length, 0);
