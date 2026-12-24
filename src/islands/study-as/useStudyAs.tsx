import { useCallback, useRef, useState, type ComponentType, type ReactNode, type RefObject } from 'react';
import type { Kept } from './kept';
import type { Source } from './plan';

export interface StudyAsProps {
  source: Source;
  phone: boolean;
  /** The student's changes, which outlive the dialog. */
  kept: Kept;
  /** The builder's menu button, which takes focus back when the switcher closes. */
  returnFocus: RefObject<HTMLElement | null>;
  onStudying: () => void;
  onClose: () => void;
  onFail: () => void;
}

export const FAILED = 'This could not be opened. Check your connection and try again.';

/**
 * "Study this set as..." for a builder. The builder stays mounted, and hidden while `studying`, so the set never leaves
 * the page and nothing is stored (D-210). The switcher's code loads the first time it is opened; if it cannot load, the
 * builder and the set stay as they are.
 */
export function useStudyAs(phone: boolean, returnFocus: RefObject<HTMLElement | null>): { open: (source: Source) => void; forget: () => void; studying: boolean; screen: ReactNode } {
  const [shown, setShown] = useState<{ source: Source; Screen: ComponentType<StudyAsProps> } | null>(null);
  const [studying, setStudying] = useState(false);
  const loading = useRef(false);
  // The same as `newKept()`, written here so that the switcher's code still loads only when it is opened.
  const kept = useRef<Kept>({ edits: new Map(), drafts: new Map() });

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

  const open = useCallback((source: Source) => {
    if (loading.current) return;
    loading.current = true;
    import('./StudyAs')
      .then((module) => setShown({ source, Screen: module.default }), () => window.alert(FAILED))
      .finally(() => { loading.current = false; });
  }, []);

  /** For a builder that starts another set. */
  const forget = useCallback(() => { kept.current = { edits: new Map(), drafts: new Map() }; }, []);

  const screen = shown ? (
    <shown.Screen source={shown.source} phone={phone} kept={kept.current} returnFocus={returnFocus} onStudying={() => setStudying(true)} onClose={close} onFail={fail} />
  ) : null;
  return { open, forget, studying, screen };
}
