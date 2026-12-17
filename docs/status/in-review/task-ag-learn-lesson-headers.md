status: Done
Centered the lesson header and sub-headings (`#study-modes-heading`, `#lesson-reader-heading`) on `/learn/[lesson]/index.astro` per `#1507` Queue #6, and added `tests/unit/learn-lesson-headers.test.ts`.
Verified `npx astro check`, `npm run build`, and `vitest run` (`learn-lesson-headers.test.ts`, `internal-links.test.ts`). Local Playwright could not run (`ms-playwright` browser binaries absent on disk); CI will run Chromium E2E checks.
