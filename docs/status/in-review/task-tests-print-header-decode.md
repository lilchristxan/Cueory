# task-tests/print-header-decode

- Release check: `print-header-spacing.spec.ts` failed in Safari and Firefox with "Aborted by source change" from
  `img.decode()`. Switching to print media can swap the wordmark's source while it decodes. The test now waits until the
  image's current source has decoded (retrying when a source change aborts it); every assertion is unchanged.
- Verified: passes on Chromium phone, tablet and desktop. Safari and Firefox: reasoned from the CI log; the release run
  is the judge.
