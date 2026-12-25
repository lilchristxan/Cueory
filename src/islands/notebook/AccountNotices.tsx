import { useEffect, useState } from 'react';
import type { AccountNotebookStore, StoreProblems } from './notebookstore';

/**
 * What the notebook tells a signed-in student about their account, in the same style as the notice for a notebook that
 * could not open. It downloads with the account store (while the connection works), not with the page.
 */
export default function AccountNotices({ store }: { store: AccountNotebookStore }) {
  const [problems, setProblems] = useState<StoreProblems>({ accountChanged: false, deletes: null, conflict: null });
  useEffect(() => store.onProblems(setProblems), [store]);
  if (problems.accountChanged) {
    return (
      <p role="status" className="nb-error" data-account-notice="account-changed">
        You're signed in to a different account now. Reload the page to open its notebook; changes here aren't saved until then.
      </p>
    );
  }
  if (problems.deletes) {
    return (
      <p role="status" className="nb-error" data-account-notice="deletes">
        {problems.deletes === 'offline'
          ? "You're offline, so the pages you deleted are still in your account. They'll be deleted when you're back online."
          : "The pages you deleted couldn't be removed from your account yet. Cueory will keep trying."}
      </p>
    );
  }
  if (problems.conflict) {
    const { title, copy, deleted } = problems.conflict;
    return (
      <p role="status" className="nb-error" data-account-notice="conflict">
        {`"${title}" was ${deleted ? 'deleted' : 'changed'} in another tab or on another device, so your version here is now "${copy}".`}
      </p>
    );
  }
  return null;
}
