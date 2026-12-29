import { useEffect, useMemo, useSyncExternalStore } from 'react';
import type { Autosave, AutosaveSnapshot, AutosaveStore, createAutosave } from './autosave';

const idle: AutosaveSnapshot = { status: 'saved', notice: null, unsavedIds: [] };
const never = () => () => {};

/**
 * Autosave for one open notebook. `store` is null whenever nothing should be saved (a signed-out student, or a store that
 * keeps nothing yet), and then everything here stays quiet. `create` is autosave.ts's own, which downloads with the store
 * and not with the page: it is null until then.
 */
export function useAutosave(store: AutosaveStore | null, create: typeof createAutosave | null): { autosave: Autosave | null; snapshot: AutosaveSnapshot } {
  const autosave = useMemo(() => (create && store?.persists ? create({ store }) : null), [store, create]);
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
