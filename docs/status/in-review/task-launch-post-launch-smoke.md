status: draft-held — PR #1133, repair the manual post-launch smoke's four review findings and update its wordpill route. Eight isolated safeguard tests and simulated script scenarios pass; real browser and full repository verification pending. Needs Christian before readiness.

# Manual post-launch smoke

Keep this PR in draft with the founder hold. Run the manual live-host smoke only after Christian approves the release, the release is merged into main, and its live deployment is confirmed. Do not run it against staging or a preview. This is not a CI release gate.

From the verified release checkout, run:

    LIVE_BASE_URL=https://cueory.app node scripts/post-launch-smoke.mjs

The smoke requires that exact base string and checks canonical live routes at 390 × 844 and 1440 × 900: home, /play, /play/wordpill (the former /play/vialo), Sudoku, Piccline, Crossword and Tachyyy (coming-soon markers while closed), and privacy (exact level-one heading). It checks HTTP status, response headers, visible page markers and console/page errors. If the approved release changes a gate or heading, update its explicit expectation with a reviewed change rather than silently accepting either result.

For document requests, Playwright interception checks the live origin and GET method before fetching, disables redirect following, and refuses any redirect or unexpected response URL before fulfilling the browser request. Canonical routes need no redirects. The API 404 probe uses a new random path each invocation, disables redirect following, checks that exact response URL, and reports the path even on failure. The required Permissions-Policy disables camera, microphone, geolocation, payment, USB and browsing-topics, matching public/_headers. Existing CSP and other header checks remain. This checks document and API-probe boundaries, not every subresource destination; ordinary page scripts and resources still run in disposable browser contexts. The harness itself never clicks, solves, submits forms, creates accounts or directly writes storage.

Validation: both changed .mjs files passed node --check. The eight added unit-test bodies passed an isolated Node test replay with the Vitest import replaced by node:test. A simulated Playwright adapter exercised sixteen successful document checks and a fresh 404, and rejected the redirect, wrong heading, unsafe permissions, incorrect unknown-route status and wrong base scenarios. These are offline simulations, not real browser or repository passes. No live network requests were made. See PR discussion for exact-head evidence and remaining gates.

Before readiness: run the pinned Node version, locked dependencies and npm run verify on the current staging integration, including the actual Vitest tests. Independently verify Playwright redirect interception with a synthetic two-hop redirect fixture, then obtain required exact-head CI, Workers preview, independent review, and Christian's explicit release approval. Never use the live smoke itself to establish pre-release safety. Do not remove the hold just because an isolated test passes.
