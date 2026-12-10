status: Done
Updated `openAt()` in `tests/e2e/glove-message-note.spec.ts` to wait for `sessionStorage.getItem(VISIT_STORAGE_KEY)` when `glove-note-region` is present so `jump()` never advances the clock before `startGloveNote()` records the visit start, and added a regression test delaying `glovenote.*.js` by 2s via `page.route()`.
Verified `npx astro check` (0 errors) and `npm run build` (passed). Could not re-run Playwright locally after deleting local browser caches (`ms-playwright/chromium_headless_shell-1248` missing on disk); Chromium CI runs on the PR.
