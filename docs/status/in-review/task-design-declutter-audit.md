status: in review. design-clarity audit of staging, plus a small declutter pull request and a sweep test that keeps it that way.

- Fixed: the "how to play" dialog keeps "got it" pinned at the bottom (no scrolling to the end of the rules), and its intro line aligns with the list under it.
- Fixed: the header logo link is a full 44 px tall on phones (the artwork is unchanged).
- Fixed: hello cards buttons and messages use the site's lowercase style, and the duplicate "press the card to turn it over" line under the card is now screen-reader only (the card already says "tap to turn over").
- Added: `tests/e2e/design-clarity.spec.ts`, which checks 40 key pages in phone, phone in Evening, tablet and desktop for sideways scroll, controls under 44 x 44 px (header and footer included) and controls covering each other. Three known overlaps are listed in the spec with their owners.
- Changed expectation: `tests/e2e/hello-cards.spec.ts` button and message names are lowercase now (flip next card, keep going, you made the world friendlier today.), because the design intentionally changed.
- Not touched (open pull requests own these files): see the deferred list in the audit findings.
- Needs Christian's decision: D-pending, the home games pager's dots overlap the play button by design (approved board); say if the dots should move so the boxes never overlap.
