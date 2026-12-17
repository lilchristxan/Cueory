status: Med math launch plumbing proposal (docs/proposals/med-math-launch.md): how approved questions load from the private repository and how a permission-checked function checks answers. Proposal only, no code or migration.
decision: D-pending: Guests: Christian said on 2026-11-28 that guests get 10 unsaved adaptive questions, which conflicts with D-130 (2026-11-02, practice questions account-only) and is not in DECISIONS.md; reconcile them, and choose a small guest-only pool (recommended) or the whole bank.
decision: D-pending: Hourly and daily limits on answers a signed-in student may check (suggested: the existing 200 an hour plus a daily cap).
decision: D-pending: Content load is run by Christian in Terminal (recommended) or by a manually triggered GitHub job with stored secrets.
decision: D-pending: Each load writes an audit record (who, when, counts, commit hash, never question text), recommended.
decision: D-pending: Store the student's rounding choice with each med math attempt, or only right or wrong.
decision: D-pending: Offline practice allowed with answers checked later, or practice needs a connection.
