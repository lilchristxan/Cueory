status: Done
Centered `#account-heading` on `/account` (`src/pages/account.astro`) per `#1507` Queue #6, and added `tests/unit/account-page.test.ts`.
Verified `npx astro check`, `npm run build`, and `vitest run` (`account-page.test.ts`, `internal-links.test.ts`, `build-output.test.ts`). Local Playwright could not run (`ms-playwright` browser binaries absent on disk); CI will run Chromium E2E checks.
