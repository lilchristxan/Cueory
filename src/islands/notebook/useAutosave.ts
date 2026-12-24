import { useEffect, useMemo, useSyncExternalStore } from 'react';
import { createAutosave, type Autosave, type AutosaveSnapshot, type AutosaveStore } from './autosave';

const idle: AutosaveSnapshot = { status: 'saved', notice: null, unsavedIds: [] };
const never = () => () => {};

/**
 * Autosave for one open notebook. `store` is null whenever nothing should be saved (a signed-out student, or a store that
 * keeps nothing yet), and then everything here stays quiet.
 */
export function useAutosave(store: AutosaveStore | null): { autosave: Autosave | null; snapshot: AutosaveSnapshot } {
  const autosave = useMemo(() => (store && store.persists ? createAutosave({ store }) : null), [store]);
  useEffect(() => {
    if (!autosave) return;
    const stop = autosave.start(window);
    return () => {
      stop();
      autosave.dispose();
    };
  }, [autosave]);
  const snapshot = useSyncExternalStore(
    autosave ? autosave.subscribe : never,
    autosave ? autosave.snapshot : () => idle,
    () => idle,
  );
  return { autosave, snapshot };
}
