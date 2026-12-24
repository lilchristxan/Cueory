import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { Mode } from '../../study-set/tools';
import type { StudySetDialogProps } from './StudySetDialog';
import ErrorBoundary from '../ErrorBoundary';
import { CrashNote } from './CrashNote';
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
  /** Adds to what the tool holds at that moment, without the dialog. */
  add: Props<M>['onImport'];
  node: ReactNode;
}

const onControl = (el: Element | null): HTMLElement | null => (el instanceof HTMLElement && el !== document.body ? el : null);

/**
 * The import and export dialog for one tool. It downloads, with every reader, the first time it is needed. `tool` is read
 * again on every render, so a file that takes a moment to load is never added to an older copy of the student's work.
 */
export function useStudySetDialog<M extends Mode>(mode: M, tool: Omit<Props<M>, 'mode' | 'onClose' | keyof Opening<M>>): StudySetHandle<M> {
  const [shown, setShown] = useState<{ module: Loaded; how: Opening<M> } | null>(null);
  const [waiting, setWaiting] = useState<{ module: Loaded; how: Opening<M> } | null>(null);
  /** How the dialog was opened when it failed, to open it that way again. */
  const [crashed, setCrashed] = useState<{ module: Loaded; how: Opening<M> } | null>(null);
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

  const start = async (): Promise<Loaded | null> => {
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
      loading.current = null;
      if (live.current) setSlow(false);
    }
  };
  /** One download at a time: a second file waits for the same one. */
  const load = () => (loading.current ??= start());
  const open = (how: Opening<M> = {}) => {
    if (opening.current) return;
    opening.current = true;
    setWaiting(null);
    setCrashed(null);
    // `load` may have run just before, for a file that then turned out to need the dialog.
    const typedBefore = typed.current;
    const from = opener.current;
    void load().then((module) => {
      opening.current = false;
      if (!live.current) return;
      if (!module) return window.alert(LOAD_FAILED);
      if (how.source) opener.current = from;
      // A student who started typing meanwhile keeps their place, and opens the dialog when ready.
      if (typed.current || (how.source && typedBefore)) setWaiting({ module, how });
      else setShown({ module, how });
    });
  };

  const Dialog = shown?.module.StudySetDialog;
  const returnFocus = { get current() { return opener.current?.isConnected ? opener.current : latest.current.returnFocus?.current ?? null; } };
  /** The dialog is off the page by now. Its own clean-up gives focus back, unless it failed before it was drawn. */
  const crash = () => {
    setCrashed(shown);
    setShown(null);
    requestAnimationFrame(() => {
      if (live.current && !onControl(document.activeElement)) returnFocus.current?.focus();
    });
  };
  return {
    open,
    load,
    older: async () => {
      const module = await load();
      if (!module && live.current) window.alert(LOAD_FAILED);
      return module && module.olderText(mode, latest.current.current);
    },
    add: (added) => latest.current.onImport(added),
    node: (
      <>
        {slow || waiting ? (
          <div className="study-set-loading" role="status" data-testid="study-set-loading">
            {waiting ? (
              <button type="button" onClick={() => { setShown(waiting); setWaiting(null); }}>Open {waiting.how.tab === 'export' ? 'export' : 'import'}</button>
            ) : 'Opening…'}
          </div>
        ) : null}
        {crashed ? <CrashNote onRetry={() => { setShown(crashed); setCrashed(null); }} onClose={() => { setCrashed(null); returnFocus.current?.focus(); }} /> : null}
        {shown && Dialog ? (
          <ErrorBoundary fallback={null} onError={crash}>
            <Dialog {...tool} {...shown.how} mode={mode} returnFocus={returnFocus} onClose={() => setShown(null)} />
          </ErrorBoundary>
        ) : null}
      </>
    ),
  };
}
