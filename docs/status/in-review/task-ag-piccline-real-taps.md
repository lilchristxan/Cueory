status: Done
Updated `playWord()` in `tests/e2e/piccline-share.spec.ts` to scroll the board into view, read letter centers once per word, and tap via `page.touchscreen.tap` / `page.mouse.click` while waiting on `data-look` transitions (`picked`, then `theme|special` on the final tap), and added `test.use({ trace: 'on-first-retry' })` at the top of `tests/e2e/piccline-share.spec.ts`.
Root cause of the ~0.8s/tap Safari overhead: Playwright's `trace: 'retain-on-failure'` recorder snapshotting the DOM on every tap (`--trace off` on `webkit-phone` x5 dropped each run from `42.0s–49.7s` to `2.5s–6.4s`, `5 passed in 19.3s`); the page itself is fast.
25-run multi-engine proof (`ALL_ENGINES=1 npx playwright test tests/e2e/piccline-share.spec.ts -g "finishing the board" --project=webkit-phone --project=webkit-desktop --project=firefox-desktop --project=desktop --project=phone --repeat-each=5`):
- Before (`locator.click()` + `retain-on-failure`): 25 passed in 3.8m (`webkit-phone`: 46.3s–54.2s).
- After coordinate taps only (`retain-on-failure`): 25 passed in 3.3m (`webkit-phone`: 42.0s–49.7s).
- After coordinate taps + `trace: 'on-first-retry'`: 25 passed in 57.4s (`webkit-phone`: 10.4s–11.6s, `desktop`/`phone`/`firefox-desktop`/`webkit-desktop`: 4.0s–5.5s).
