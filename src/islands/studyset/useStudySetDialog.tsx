import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { Mode } from '../../study-set/tools';
import type { StudySetDialogProps } from './StudySetDialog';

type Loaded = typeof import('./StudySetDialog');

/** Loads the import and export dialog, with every reader, the first time it is needed. Null when it cannot be loaded. */
export async function loadStudySet(): Promise<Loaded | null> {
  try {
    return await import('./StudySetDialog');
  } catch {
    return null;
  }
}

export const LOAD_FAILED = 'Import and export could not open. Check your connection, then try again.';

type Props<M extends Mode> = StudySetDialogProps<M>;
type Opening<M extends Mode> = Pick<Props<M>, 'tab' | 'source'>;

export interface StudySetHandle<M extends Mode> {
  open: (how?: Opening<M>) => void;
  /** Adds to what the tool holds at that moment, without the dialog. */
  add: Props<M>['onImport'];
  node: ReactNode;
}

/**
 * The dialog for one tool. `tool` is read again on every render, so a file that takes a moment to load is never added to an
 * older copy of the student's work.
 */
export function useStudySetDialog<M extends Mode>(mode: M, tool: Omit<Props<M>, 'mode' | 'onClose' | keyof Opening<M>>): StudySetHandle<M> {
  const [shown, setShown] = useState<{ module: Loaded; how: Opening<M> } | null>(null);
  const latest = useRef(tool);
  latest.current = tool;
  const live = useRef(true);
  const loading = useRef(false);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);
  const open = (how: Opening<M> = {}) => {
    if (loading.current) return;
    loading.current = true;
    void loadStudySet().then((module) => {
      loading.current = false;
      if (!live.current) return;
      if (module) setShown({ module, how });
      else window.alert(LOAD_FAILED);
    });
  };
  const Dialog = shown?.module.StudySetDialog;
  return {
    open,
    add: (added) => latest.current.onImport(added),
    node: shown && Dialog ? <Dialog {...tool} {...shown.how} mode={mode} onClose={() => setShown(null)} /> : null,
  };
}
