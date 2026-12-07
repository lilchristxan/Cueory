status: Done

Preserved keyboard focus in `src/islands/ProfilePage.tsx` when opening the date editor (focuses the date input), closing on save/cancel (restores focus to `add a date` / `change date`), and when clearing the date fails (moves focus to the date input), with Playwright tests in `tests/e2e/profile.spec.ts`.
