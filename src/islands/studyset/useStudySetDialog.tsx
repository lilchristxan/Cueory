import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { Mode } from '../../study-set/tools';
import { takeTurn } from './oneAtATime';
import type { StudySetDialogProps } from './StudySetDialog';
import '../../styles/study-set-loading.css';

type Loaded = typeof import('./StudySetDialog');

export const LOAD_FAILED = 'Import and export could not open. Check your connection, then try again.';
/** A dialog that is already here opens at once, with no word about it. */
const QUIET_MS = 300;

type Props<M extends Mode> = StudySetDialogProps<M>;
type Opening<M extends Mode> = Pick<Props<M>, 'tab' | 'source'>;

export interface StudySetHandle<M extends Mode> {
  open: (how?: Opening<M>) => void;
  /** Loads the readers, for a file that may not need the dialog. Null when they cannot be loaded. */
  load: () => Promise<Loaded | null>;
  /** The older CSV with a guard on its cells. Null, with a message, when the writers cannot be loaded. */
  older: () => Promise<string | null>;
  /** Adds to what the tool holds at that moment, without the dialog. Returns why not, when it did not. */
  add: Props<M>['onImport'];
  node: ReactNode;
}

const onControl = (el: Element | null): HTMLElement | null => (el instanceof HTMLElement && el !== document.body ? el : null);

/**
 * The import and export dialog for one tool. It downloads, with every reader, the first time it is needed. `tool` is read
 * again on every render, so a file that takes a moment to load is never added to an older copy of the student's work.
 * `editing` is false once the student has left the tool's edit view: whatever is here goes, and nothing opens there.
 */
export function useStudySetDialog<M extends Mode>(mode: M, tool: Omit<Props<M>, 'mode' | 'onClose' | keyof Opening<M>>, editing = true): StudySetHandle<M> {
  const [shown, setShown] = useState<{ module: Loaded; how: Opening<M> } | null>(null);
  const [waiting, setWaiting] = useState<{ module: Loaded; how: Opening<M> } | null>(null);
  const [slow, setSlow] = useState(false);
  const latest = useRef(tool);
  latest.current = tool;
  const live = useRef(true);
  const loading = useRef<Promise<Loaded | null> | null>(null);
  const opening = useRef(false);
  const typed = useRef(false);
  const opener = useRef<HTMLElement | null>(null);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);

  const here = useRef(editing);
  here.current = editing;
  /** Goes up when a dialog still on its way is no longer wanted. */
  const turn = useRef(0);
  const putAway = useRef(() => {
    turn.current += 1;
    opening.current = false;
    setSlow(false);
    setWaiting(null);
    setShown(null);
  });
  useEffect(() => {
    if (!editing) putAway.current();
  }, [editing]);

  const start = async (): Promise<Loaded | null> => {
    takeTurn(putAway.current);
    typed.current = false;
    opener.current = onControl(document.activeElement);
    const onInput = () => {
      typed.current = true;
    };
    document.addEventListener('input', onInput, true);
    const timer = window.setTimeout(() => live.current && setSlow(true), QUIET_MS);
    try {
      return await import('./StudySetDialog');
    } catch {
      return null;
    } finally {
      window.clearTimeout(timer);
      document.removeEventListener('input', onInput, true);
      if (live.current) setSlow(false);
    }
  };
  /** One download at a time: a second file waits for the same one. */
  const load = () => {
    if (loading.current) return loading.current;
    const now = start();
    loading.current = now;
    // Cleared out here, not in `start`: that can end before this line, when the import fails at once.
    void now.then(() => { loading.current = null; });
    return now;
  };
  const open = (how: Opening<M> = {}) => {
    if (opening.current) return;
    takeTurn(putAway.current);
    // One that failed, or waits, can still be here with its message.
    putAway.current();
    opening.current = true;
    const mine = turn.current;
    // `load` may have run just before, for a file that then turned out to need the dialog.
    const typedBefore = typed.current;
    const from = opener.current;
    void load().then((module) => {
      if (!live.current || mine !== turn.current) return;
      opening.current = false;
      if (!here.current) return;
      if (!module) return window.alert(LOAD_FAILED);
      if (how.source) opener.current = from;
      // A student who started typing meanwhile keeps their place, and opens the dialog when ready.
      if (typed.current || (how.source && typedBefore)) setWaiting({ module, how });
      else setShown({ module, how });
    });
  };

  const Dialog = shown?.module.StudySetDialog;
  const returnFocus = { get current() { return opener.current?.isConnected ? opener.current : latest.current.returnFocus?.current ?? null; } };
  /** For a file, which may turn out to need no dialog. */
  const loadFor = () => {
    takeTurn(putAway.current);
    putAway.current();
    return load();
  };
  return {
    open,
    load: loadFor,
    older: async () => {
      const module = await loadFor();
      if (!module && live.current) window.alert(LOAD_FAILED);
      return module && module.olderText(mode, latest.current.current);
    },
    add: (added) => {
      try {
        return latest.current.onImport(added);
      } catch (error) {
        console.error(error);
        return 'This could not be added. Try again.';
      }
    },
    node: (
      <>
        {slow || waiting ? (
          <div className="study-set-loading" role="status" data-testid="study-set-loading">
            {waiting ? (
              <button type="button" onClick={() => { setShown(waiting); setWaiting(null); }}>Open {waiting.how.tab === 'export' ? 'export' : 'import'}</button>
            ) : 'Opening…'}
          </div>
        ) : null}
        {shown && Dialog ? <Dialog {...tool} {...shown.how} mode={mode} returnFocus={returnFocus} onClose={() => setShown(null)} /> : null}
      </>
    ),
  };
}
