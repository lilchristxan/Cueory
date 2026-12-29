import type { NotebookPage } from './pages';

/**
 * The one place the notebook would keep pages. In this pull request nothing is kept: no database, no local storage, no
 * file. Pages live in the open tab and are gone when it closes.
 *
 * The database pull request fills this in (it needs Christian's approval: it adds tables, row-level security and
 * functions). Until then `savePage` does nothing, and `persists` is false so the editor can warn before the tab closes.
 */
export interface NotebookStore {
  /** True once pages are really kept somewhere. */
  readonly persists: boolean;
  /** Called after a page changes while a student is signed in. */
  savePage(page: NotebookPage): Promise<void>;
  /** Called when a page is renamed, moved, trashed or restored; the same seam, so one place changes later. */
  loadPages(): Promise<NotebookPage[]>;
}

export const notebookStore: NotebookStore = {
  persists: false,
  async savePage() {
    // TODO(notebook database PR): write the page through a permission-checked RPC function, with row-level security.
  },
  async loadPages() {
    // TODO(notebook database PR): read the signed-in student's own pages.
    return [];
  },
};
