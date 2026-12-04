status: in review. design audit of staging, plus two small fixes. the header logo height and the overlap sweep were already merged in #1411 and #1410, so they are dropped here.

- Fixed: the "how to play" dialog keeps "got it" pinned at the bottom (no scrolling to the end of the rules), and its intro line aligns with the list under it.
- Fixed: hello cards buttons and messages use the site's lowercase style, and the duplicate "press the card to turn it over" line under the card is now screen-reader only (the card already says "tap to turn over").
- Changed expectation: `tests/e2e/hello-cards.spec.ts` button and message names are lowercase now (flip next card, keep going, you made the world friendlier today.), because the design intentionally changed.

- Dropped as duplicates: header logo tap height (#1411) and the page sweep spec (#1410, #1411).
- Changed expectation: tests/e2e/hello-cards.spec.ts names are lowercase now (flip next card, keep going, you made the world friendlier today.), because the design intentionally changed.
