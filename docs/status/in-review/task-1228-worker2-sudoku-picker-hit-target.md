status: ChatGPT worker2 — issue #1228: Sudoku difficulty picker has an explicit minimum 44px tap height in WebKit; existing `sudoku-frame-followup.spec.ts` verifies 44×44 controls at phone, tablet and desktop sizes in Light and Evening. Awaiting CI, a WebKit run and independent review before merge.

## Scope

The only application change is the Sudoku route's `.game-frame-select`. The existing Sudoku regression suite gains enlarged-text checks in both palettes, with no existing assertion changed. No shared game controls, tokens, security configuration, content, or data storage change.

## Why

The native WebKit select was measured at 240×27.65625px despite `min-block-size` set to the button-size token. An explicit `block-size: max(var(--game-frame-btn-size), 2em)` preserves 44px at ordinary text sizes and grows with enlarged text.

## Verification

- Inspected the failing reproduction in issue #1228 and the existing six-case Playwright regression in `tests/e2e/sudoku-frame-followup.spec.ts`.
- Static review: style is limited to Sudoku, uses existing design token, and does not alter the select's events, label or disabled behavior.
- Isolated local Chromium CSS fixture: the picker measured 240×44px with 16px text and 240×64px with 32px text, at widths 320, 390, 820 and 1440 in both color schemes. This is not a built-site or WebKit test.
- Added two focused Playwright tests at 320px with a 32px root font, checking visibility, 44px minimum width, the scaled 88px height and no document overflow. Existing checks remain intact.
- Full `npm run verify` remains blocked locally: repository checkout failed (DNS unavailable) and Node 24/WebKit are unavailable. Hosted CI and a targeted WebKit run remain required.

## Ownership

Claimed in #1228 by ChatGPT worker2. Claude/Codex reviews before merge. No self-merge.
