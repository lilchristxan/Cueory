status: Done
Retire `/progress` (`src/pages/progress.astro`), add `/progress /profile 301` in `public/_redirects`, repoint links and sign-in/auth/onboarding defaults to `/profile` (`ResultBrandMark` updated to `/play`), and update unit + E2E tests and `docs/ARCHITECTURE.md`.
`src/pages/privacy.astro` is intentionally left untouched per `#1507` (Claude/Christian will update its `/progress` link), so `tests/unit/internal-links.test.ts` (`privacy.html: <a> href="/progress" — missing /progress`) and `tests/e2e/privacy-page.spec.ts` fail on that single link until `privacy.astro` is updated.
