import { expect, test } from '@playwright/test';

// The "still building" strip must read as a proper sentence at every width (Christian, 2 Dec 2026).
const WIDE = "We're still building. Please support (opens in a new tab) our development. More coming soon!";
const NARROW = "We're still building. Support (opens in a new tab) our development.";

for (const [name, width, expected] of [
  ['phone 390px', 390, NARROW],
  ['desktop 1440px', 1440, WIDE],
] as const) {
  test(`building notice reads as a full sentence on ${name}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.goto('/support');
    const notice = page.getByTestId('building-notice');
    await expect(notice).toHaveText(expected, { useInnerText: true });
    await expect(notice.getByRole('link', { name: width < 640 ? /^Support/ : /^support/ })).toHaveAttribute('href', 'https://ko-fi.com/cueory');
  });
}
