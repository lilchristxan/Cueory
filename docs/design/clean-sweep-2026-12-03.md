# Design clean sweep, 3 December 2026

Pages checked at 390, 820 and 1440 wide (light; dark for home, learn and wordpill) as built on staging: home, about,
support, learn and the Med-Surg units, unit m00, a lesson and its learn mode, play, wordpill, piccline, the math
pages, privacy, terms, disclaimer and 404. Screenshots: `/tmp/sweep/` (before) and `/tmp/sweep/after/` (after, the
pages that changed). No sideways scroll was found at 390, 820 or 1440. The anatomy lab and CRM were not touched.

| Page | Viewport | Finding | Status |
| --- | --- | --- | --- |
| Home | phone | The logo link in the header was 120 x 38 px, under the 44 px minimum. | Fixed: the link keeps a 44 px tap height; the logo stays centred and the same size (`SiteHeader.astro`). |
| Game pages (wordpill, piccline, others) | phone | The "other games" chips broke "sudoku" as "sudok / u" and "crossword" mid-word. | Fixed: syllable hyphenation ("cross-word"), smaller type, no mid-word break of short names (`gameframe.css`). |
| About | all | Photo credit links (Wikimedia Commons, CC BY-SA) look like overlapping controls only because the line wraps. | Left: they are inline prose links, which the repo exempts. |
| Home | all | Big empty bands between sections in full-page screenshots. | Left: the sections fade in on scroll; they are filled in a real browser. |
| Learn | all | Two progress bars stacked at the top (sample unit card and "0% studied"). | Left, see For Christian. |
| Learn | all | "0% studied" under the study loop is a percentage; the units list itself has none. | Left, see For Christian. |
| Unit m00 | phone | The topic card repeats the page title as its own heading. | Left, see For Christian. |
| Lesson | phone | Seven study-mode tiles leave "questions" alone on the last row. Nothing from the removed reader remains. | Left, see For Christian. |
| Game pages | desktop | The "next game" deck is cut off at the right edge; two flag buttons (rail and footer). | Left, see For Christian. |
| Study screens | all | Interface words such as "practice questions" are lowercase; study screens use normal capitals. | Left: a copy change, not layout. |
| Legal pages, 404, support, math, play | all | Nothing wrong found: one h1, 44 px targets, plain "<" back controls. | n/a |
| plain-back-buttons spec | desktop | One CI failure ("/play/wordpill" focus). Not reproduced in 32 runs, also under CPU load. | Test now asks for focus again until it holds (late page work can move focus once on a slow machine); the page was not changed. |

## For Christian

1. Learn page: the sample unit card and the "0% studied" row each have a bar. Merge into one? (`/tmp/sweep/learn-390.png`)
2. Learn page: keep or remove "0% studied" (you asked for no percentages on the units list). (`/tmp/sweep/learn-390.png`)
3. Unit page: the first card repeats the page title. Drop its heading? (`/tmp/sweep/unit-390.png`)
4. Lesson page: seven mode tiles on two columns leave one alone. (`/tmp/sweep/lesson-390.png`)
5. Game pages on desktop: the other-games deck is clipped on the right and there are two flag buttons. (`/tmp/sweep/wordpill-1440.png`)
6. Study screen wording: capital letters on interface labels. (`/tmp/sweep/unit-390.png`)

## What now guards this

`tests/e2e/design-clean-sweep.spec.ts` (phone and desktop): one h1 per page, no overlapping controls, 44 px targets in the
header and footer (same rule as `tap-targets.spec.ts`, now in `tap-target-rules.ts`), bare back chevrons, no sideways
scroll at 320 on home and learn, no percentages in the units list, no BodyParts3D or Kit small print on home.
