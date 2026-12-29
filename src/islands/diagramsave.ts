/**
 * Saving a student's diagram. Christian's rule (2026-12-05): nothing a student makes is kept unless they have an
 * account, so a signed-out student can draw and export but never has anything written to this browser, and the
 * editor shows one "Sign in to save" action where Save would be.
 *
 * TODO(Christian's approval of a database change): saving for signed-in students needs a table and policies, which
 * are not part of this work. When approved, `saveDiagram` is the one place to call the save function (a
 * permission-checked RPC, like the other study progress) and `canSave` turns the signed-in state into a Save button.
 * Until then a signed-in student sees no Save action at all.
 */
import type { SessionState } from './supabaseclient';

/** Where the "Sign in to save" action goes. */
export const SIGN_IN_HREF = '/signin';

export type SaveAction = 'sign-in' | 'none';

/** Which action sits where Save would be. Signed in: none yet (saving waits on the database change). */
export function saveAction(session: SessionState | null): SaveAction {
  return session && session.signedIn ? 'none' : 'sign-in';
}
