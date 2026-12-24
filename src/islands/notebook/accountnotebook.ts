import { createAutosave } from './autosave';
import type { Clip } from './clips';
import { keepBoth, mergeStored, withoutDeleted } from './accountpages';
import { startLoadRetry, type LoadState } from './loadretry';
import { openNotebookStore, type AccountNotebookStore } from './notebookstore';
import type { NotebookPage } from './pages';

/**
 * A signed-in student's notebook, opened from their account: the store, reading the pages (tried again until it works)
 * and keeping both versions when a page changed somewhere else. NotebookApp downloads it only once a student is signed in.
 */
export interface AccountHost {
  /** Clips saved before this download arrived, recorded as soon as it does. */
  earlyClips: Array<{ page: NotebookPage; clip: Clip }>;
  /** Pages deleted for good before it arrived: deleted from the account before its pages are read. */
  earlyDeletes: string[];
  /** Every page deleted for good in this tab: a read never puts one back. */
  deleted: ReadonlySet<string>;
  onStore(store: AccountNotebookStore, create: typeof createAutosave): void;
  onState(state: LoadState): void;
  /**
   * Puts pages that are already saved into the list, with the text typed in the last moments kept. `moved` names a page
   * whose text here goes on under a new id: the open editor stays with it.
   */
  adopt(saved: readonly NotebookPage[], change: (pages: NotebookPage[]) => NotebookPage[], moved?: { id: string; copyId: string }): void;
  onReady(): void;
}

export function openAccountNotebook(host: AccountHost): () => void {
  const store = openNotebookStore();
  store.onConflict((conflict) => {
    host.adopt(conflict.account ? [conflict.account] : [], (pages) => keepBoth(pages, conflict), conflict);
  });
  return startLoadRetry({
    load: async () => {
      // The notices download now, while the connection works, so they can show when it doesn't.
      await import('./AccountNotices');
      host.onStore(store, createAutosave);
      for (const early of host.earlyClips.splice(0)) store.saveClip(early.page, early.clip).catch(() => undefined);
      const early = host.earlyDeletes.splice(0);
      if (early.length) {
        try {
          await store.deletePages(early);
        } catch (error) {
          host.earlyDeletes.unshift(...early);
          throw error;
        }
      }
      return store.loadPages();
    },
    onLoaded: (read) => {
      const kept = withoutDeleted(read, host.deleted);
      if (kept.length) host.adopt(kept, (pages) => mergeStored(pages, kept));
      host.onReady();
    },
    onState: host.onState,
  });
}
