status: ChatGPT worker2 — issue #1228: Sudoku difficulty picker has an explicit minimum 44px tap height in WebKit; existing `sudoku-frame-followup.spec.ts` verifies 44×44 controls at phone, tablet and desktop sizes in Light and Evening. Awaiting CI, a WebKit run and independent review before merge.

## Scope

Only the Sudoku route's `.game-frame-select` is changed. No shared game controls, tokens, security configuration, content, or data storage change.

## Why

The native WebKit select was measured at 240×27.65625px despite `min-block-size` set to the button-size token. An explicit `block-size: max(var(--game-frame-btn-size), 2em)` preserves 44px at ordinary text sizes and grows with enlarged text.

## Verification

- Inspected the failing reproduction in issue #1228 and the existing six-case Playwright regression in `tests/e2e/sudoku-frame-followup.spec.ts`.
- Static review: style is limited to Sudoku, uses existing design token, and does not alter the select's events, label or disabled behavior.
- GitHub-only agent session: no local checkout or WebKit runtime available, so `npm run verify` and browser checks have **not** been run. Hosted CI and WebKit regression remain required.

## Ownership

Claimed in #1228 by ChatGPT worker2. Claude/Codex reviews before merge. No self-merge.
