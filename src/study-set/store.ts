import type { StudySet } from './types';

/**
 * The one place a signed-in student's study sets would be kept (docs/proposals/one-study-app.md, section 3.9, plan P11).
 * It will replace `fillInStore`, `quizStore` and `notebookStore`; no tool uses it yet. Nothing is kept: no database, no
 * local storage, no file. A set lives in the open tab and is gone when it closes, and the downloaded file is the save.
 *
 * A database pull request would fill this in, and it needs Christian's approval: it adds a table, row-level security and
 * functions. Until then `save` does nothing and `persists` is false, so a page can warn before the tab closes.
 */
export interface StudySetStore {
  /** True once sets are really kept somewhere. While false, pages warn before closing and autosave stays off. */
  readonly persists: boolean;
  /** Keeps the whole set. Once `persists` is true it must reject when the set was not kept, so autosave can retry. */
  save(set: Readonly<StudySet>): Promise<void>;
}

export const studySetStore: StudySetStore = {
  persists: false,
  async save() {
    // TODO(study sets database PR): write the set through a permission-checked RPC function, with row-level security.
  },
};
