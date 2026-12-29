import type { Quiz } from './quiz';

/**
 * The one place a signed-in student's quiz would be kept. In this pull request nothing is kept: no database, no local
 * storage, no file. A quiz lives in the open tab and is gone when it closes (Christian, 2026-12-06).
 *
 * The database pull request fills this in (it needs Christian's approval: tables, row-level security and functions).
 * Until then `save` does nothing and `persists` is false, so the page warns before the tab closes.
 */
export interface QuizStore {
  /** True once quizzes are really kept somewhere. */
  readonly persists: boolean;
  save(quiz: Quiz): Promise<void>;
}

export const quizStore: QuizStore = {
  persists: false,
  async save() {
    // TODO(practice quiz database PR): write the quiz through a permission-checked RPC function, with row-level security.
  },
};
