status: In review. A realistic medication kit and seven-rights case studies for the nursing math course: drug labels, vials and tablets, syringes you pull to the dose, patient bands, clocks in 24-hour time, a body map, tablet splitting and the three label checks. It runs on labeled samples and builds on staging and previews only; the live build has no case study pages at all and the module pages gain no links there.
- New page `/learn/math/<module>/case/<case>`, fed by `content/samples/math-cases.json`. Module pages list their cases under the practice tiles where samples show.
- Tests: `tests/e2e/math-case-study.spec.ts` (keyboard, touch, wrong pick, three checks, one and a half tablets, no sideways scroll, axe) and the drafts-closed checks in `tests/unit/math-live-honest.test.ts`.
- The content checker (`scripts/check-content/validate.ts`) knows the case-study sample format, and the public-content inventory lists the new sample file.
- The injection site is picked on the figure itself (keyboard and tap), with no separate row of site buttons (Christian, 2026-12-17).

D-pending:
- Sample drug names stay made-up in the public repository. Real generic-name cases are drafted in the private question repository for Christian's sign-off.
- The body map takes the site from the order and never teaches site choice.
- Answers for real cases must move behind a checked RPC before real content loads.
