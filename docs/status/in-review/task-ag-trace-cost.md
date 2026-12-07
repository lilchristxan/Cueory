status: Done
Set `trace: { mode: 'retain-on-failure', snapshots: false }` in `playwright.config.ts` and removed the per-file `test.use` override from `tests/e2e/piccline-share.spec.ts`.
Step 1 (`piccline-share.spec.ts -g "finishing the board"` on `webkit-phone`, `--repeat-each=5`):
- `--trace off` (from #1524): `5 passed in 19.3s` (`2.5s–6.4s`).
- Option A (`screenshots: false`, DOM snapshots kept): `5 passed in 24.8s` (`3.4s–8.6s`).
- Option B (`snapshots: false`, screenshots kept): `5 passed in 19.6s` (`3.1s–7.5s`).
Chose `snapshots: false` per `#1507` 2:55 AM update: Chromium only speeds up with `snapshots: false` (50 game tests: 121 s with them vs 93 s without, 119 s with `screenshots: false`), while Safari is fast with either (`19.6s` vs `24.8s`).
Step 4 (`play.spec.ts` + `game-results.spec.ts` on `webkit-phone`, `webkit-desktop`, `firefox-desktop`, 168 tests):
- Measured earlier for `screenshots: false`: `4.3m` -> `3.6m`.
