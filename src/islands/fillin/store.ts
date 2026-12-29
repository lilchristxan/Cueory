import type { Line } from './model';

/**
 * The one place a signed-in student's fill-in sets would be kept. In this pull request nothing is kept: no database, no local
 * storage, no file. A set lives in the open tab and is gone when it closes.
 *
 * The database pull request fills this in (it needs Christian's approval: it adds tables, row-level security and functions).
 * Until then `save` does nothing and `persists` is false, so the page can warn before the tab closes.
 */
export interface FillInStore {
  readonly persists: boolean;
  save(title: string, lines: readonly Line[]): Promise<void>;
}

export const fillInStore: FillInStore = {
  persists: false,
  async save() {
    // TODO(fill-in database PR): write the set through a permission-checked RPC function, with row-level security.
  },
};
