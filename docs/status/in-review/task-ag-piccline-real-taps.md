status: Done
Updated `playWord()` in `tests/e2e/piccline-share.spec.ts` to scroll the board into view, read letter centers once per word, and tap via `page.touchscreen.tap` / `page.mouse.click` while waiting on `data-look` transitions (`picked`, then `theme|special` on the final tap).
25-run multi-engine proof (`ALL_ENGINES=1 npx playwright test tests/e2e/piccline-share.spec.ts -g "finishing the board opens the share card" --project=webkit-phone --project=webkit-desktop --project=firefox-desktop --project=desktop --project=phone --repeat-each=5`):
- Before: 25 passed in 3.8m (slowest Safari phone runs: 46.3s–54.2s).
- After: 25 passed in 3.3m (slowest Safari phone runs: 42.0s–49.7s).
Taps are still slow in Safari (~42–50s per run on `webkit-phone`), indicating the page itself is slow per tap on Safari (separate task, per `#1507`).
