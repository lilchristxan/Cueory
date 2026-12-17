status: Done
Centered `#founder-heading` and `#pages-heading` on `/about` (`src/pages/about.astro`) so every heading and sub-heading on the page is centered per `#1507` Queue #6, and added assertions in `tests/unit/about-page.test.ts`.
Verified `npx astro check`, `npm run build`, and `vitest run` (`about-page.test.ts`, `internal-links.test.ts`, `build-output.test.ts`). Local Playwright could not run (`ms-playwright` browser binaries absent on disk); CI will run Chromium E2E checks.
