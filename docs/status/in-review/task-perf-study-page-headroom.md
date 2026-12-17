# Study pages: headroom under the JavaScript budget

status: in review; the unit pre-test pages now load 99,852 gzip bytes of initial JavaScript (was about 110,580 against the 110,592 study budget).

- The pre-test's question player (`src/islands/PretestPlayer.tsx`, which wraps `QuestionsPlayer` without the flag box)
  now loads with `React.lazy` only once a signed-in student's questions are ready. Signed-out, closed and empty states
  never download it. Nothing students see or can do changes; the intro line still appears at once.
- `tests/unit/build-output.test.ts`: the 18 `learn/pretest/m00` to `m17` routes are re-pinned at the new measured 99,852.
- Budgets, the guard script and the 10% rule are unchanged.
