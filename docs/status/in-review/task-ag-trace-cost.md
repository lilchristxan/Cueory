status: Done
Set `trace: { mode: 'retain-on-failure', screenshots: false }` in `playwright.config.ts` and removed the per-file `test.use` override from `tests/e2e/piccline-share.spec.ts`.
Step 1 (`piccline-share.spec.ts -g "finishing the board"` on `webkit-phone`, `--repeat-each=5`):
- `--trace off` (from #1524): `5 passed in 19.3s` (`2.5s–6.4s`).
- Option A (`screenshots: false`, DOM snapshots kept): `5 passed in 24.8s` (`3.4s–8.6s`).
- Option B (`snapshots: false`, screenshots kept): `5 passed in 19.6s` (`3.1s–7.5s`).
Chose Option A per `#1507` Step 2 so first-try failure traces keep DOM snapshots.
Step 4 (`play.spec.ts` + `game-results.spec.ts` on `webkit-phone`, `webkit-desktop`, `firefox-desktop`, 168 tests):
- Before (`trace: 'retain-on-failure'`): `4.3m` (`152 passed, 16 failed` pre-existing engine failures).
- After (`trace: { mode: 'retain-on-failure', screenshots: false }`): `3.6m` (`153 passed, 15 failed`).
