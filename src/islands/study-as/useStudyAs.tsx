import { useCallback, useEffect, useRef, useState, type ComponentType, type ReactNode, type RefObject } from 'react';
import type { Kept } from './kept';
import type { Source } from './plan';
import { takeTurn } from '../studyset/oneAtATime';
import '../../styles/study-set-loading.css';

export interface StudyAsProps {
  source: Source;
  phone: boolean;
  /** The student's changes, which outlive the dialog. */
  kept: Kept;
  /** The builder's menu button, which takes focus back when the switcher closes. */
  returnFocus: RefObject<HTMLElement | null>;
  onStudying: () => void;
  onClose: () => void;
  /** The switcher failed and is off the page: the builder shows again. */
  onCrash: () => string | undefined;
  /** Hands over the set as it is now. False when the builder cannot yet. */
  onRetry: () => boolean;
  onFail: () => void;
}

export const FAILED = 'The study options could not open. Check your connection, then try again.';
/** Something that is already here opens at once, with no word about it. */
const QUIET_MS = 300;

type Opened = ComponentType<StudyAsProps>;

/**
 * "Study this set as..." for a builder. The builder stays mounted, and hidden while `studying`, so the set never leaves
 * the page and nothing is stored (D-210). The switcher's code loads the first time it is opened; if it cannot load, the
 * builder and the set stay as they are.
 *
 * On a slow connection it says so, and it never opens over a student who has started typing: they get a button to open
 * it when ready, as the import and export dialog does (`studyset/useStudySetDialog.tsx`). `source` is read at the moment
 * it opens, so what was typed meanwhile is in it; null means the builder cannot hand its set over yet. `editing` is false
 * once the student has left the builder's edit view, for example to study there: then it does not open at all.
 */
export function useStudyAs(phone: boolean, returnFocus: RefObject<HTMLElement | null>, editing: boolean, source: () => Source | null): { open: () => void; forget: () => void; studying: boolean; screen: ReactNode } {
  const [shown, setShown] = useState<{ source: Source; Screen: Opened } | null>(null);
  const [waiting, setWaiting] = useState<Opened | null>(null);
  const [slow, setSlow] = useState(false);
  const [studying, setStudying] = useState(false);
  const loading = useRef(false);
  const live = useRef(true);
  const latest = useRef(source);
  latest.current = source;
  const here = useRef(editing);
  here.current = editing;
  // The same as `newKept()`, written here so that the switcher's code still loads only when it is opened.
  const kept = useRef<Kept>({ edits: new Map(), drafts: new Map() });

  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);

  /** Goes up when a switcher still on its way is no longer wanted. */
  const turn = useRef(0);
  const putAway = useRef(() => {
    turn.current += 1;
    loading.current = false;
    setSlow(false);
    setWaiting(null);
    setShown(null);
    setStudying(false);
  });
  useEffect(() => {
    if (!editing) putAway.current();
  }, [editing]);

  const close = useCallback(() => {
    setShown(null);
    setStudying(false);
    // After the render that shows the builder again: a hidden button cannot take focus.
    requestAnimationFrame(() => returnFocus.current?.focus());
  }, [returnFocus]);

  const fail = useCallback(() => {
    close();
    window.alert(FAILED);
  }, [close]);

  /** Failures since the switcher last closed by itself. */
  const failures = useRef(0);
  const crash = () => {
    setStudying(false);
    failures.current += 1;
    // Twice in a row: a change made in the switcher may be the cause. The student's set itself is never touched.
    const { edits, drafts } = kept.current;
    if (failures.current < 2 || edits.size + drafts.size === 0) return undefined;
    kept.current = { edits: new Map(), drafts: new Map() };
    return 'Your set is still here. Changes made in the study options were cleared.';
  };

  const show = (Screen: Opened): boolean => {
    const now = latest.current();
    if (!now) return false;
    setWaiting(null);
    setShown({ source: now, Screen });
    return true;
  };

  const open = async () => {
    if (loading.current) return;
    takeTurn(putAway.current);
    // One that failed, or waits, can still be here with its message.
    putAway.current();
    loading.current = true;
    const mine = turn.current;
    let typed = false;
    const onInput = () => {
      typed = true;
    };
    document.addEventListener('input', onInput, true);
    const timer = window.setTimeout(() => live.current && mine === turn.current && setSlow(true), QUIET_MS);
    let Screen: Opened | null = null;
    try {
      const module = await import('./StudyAs');
      await module.ready();
      Screen = module.default;
    } catch {
      // Said below, once the "Opening" line is gone.
    }
    window.clearTimeout(timer);
    document.removeEventListener('input', onInput, true);
    if (!live.current || mine !== turn.current) return;
    loading.current = false;
    setSlow(false);
    if (!Screen) window.alert(FAILED);
    else if (!here.current) return;
    else if (typed) setWaiting(() => Screen);
    else show(Screen);
  };

  /** For a builder that starts another set. */
  const forget = useCallback(() => {
    kept.current = { edits: new Map(), drafts: new Map() };
    putAway.current();
  }, []);

  const screen = (
    <>
      {editing && (slow || waiting) ? (
        <div className="study-set-loading study-as-loading" data-phone={phone ? '' : undefined} role="status" data-testid="study-as-loading">
          {waiting ? <button type="button" onClick={() => show(waiting)}>Open study options</button> : 'Opening…'}
        </div>
      ) : null}
      {shown ? (
        <shown.Screen source={shown.source} phone={phone} kept={kept.current} returnFocus={returnFocus} onStudying={() => setStudying(true)} onCrash={crash} onRetry={() => show(shown.Screen)} onClose={() => { failures.current = 0; close(); }} onFail={fail} />
      ) : null}
    </>
  );
  return { open: () => void open(), forget, studying, screen };
}
