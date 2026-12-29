import { expect, test, type Request } from '@playwright/test';

// wordpill was called vialo until 26 Nov 2026: the old address keeps working and sends visitors on, keeping a #hash.
test('/play/vialo goes on to /play/wordpill', async ({ page }) => {
  await page.goto('/play/vialo');
  await expect(page).toHaveURL(/\/play\/wordpill$/);
  await expect(page.getByTestId('vialo')).toBeVisible();
});

test('/play/vialo#print reaches the game and the back button does not return to the old address', async ({ page }) => {
  await page.goto('/play');
  await page.goto('/play/vialo#print');
  await expect(page).toHaveURL(/\/play\/wordpill(#print)?$/); // the game page handles #print and may clear it
  await page.goBack();
  await expect(page).toHaveURL(/\/play$/);
});

test('with JavaScript off the old address shows a plain link to the new one', async ({ browser }) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  await page.goto('/play/vialo');
  await expect(page.getByTestId('old-vialo-link')).toHaveAttribute('href', '/play/wordpill');
  await context.close();
});

// Leaving early is the point: the old address must not start any island chunk, or the browser has to cancel it (Firefox
// reports that as NS_BINDING_ABORTED) and the visitor downloads code for a page they never see.
test('/play/vialo leaves before it requests any script chunk, and nothing fails', async ({ page }) => {
  const chunks: { request: Request; beforeNewPage: boolean }[] = [];
  const failed: string[] = [];
  let newPageRequested = false;
  page.on('request', (request) => {
    const { pathname } = new URL(request.url());
    if (pathname === '/play/wordpill') newPageRequested = true;
    if (pathname.startsWith('/_astro/')) chunks.push({ request, beforeNewPage: !newPageRequested });
  });
  page.on('requestfailed', (request) => failed.push(request.url() + ' ' + (request.failure()?.errorText ?? '')));
  await page.goto('/play/vialo');
  await expect(page).toHaveURL(/\/play\/wordpill$/);
  await expect(page.getByTestId('vialo')).toBeVisible();
  await page.waitForLoadState('networkidle');
  // A chunk is the old page's if the browser asked for it before it asked for the new page, or if its Referer is the old
  // address. Waiting for the navigation event instead blamed the old page for the new page's first CSS files: Firefox can
  // report those before it reports the navigation.
  const chunksFromOldDocument: string[] = [];
  for (const { request, beforeNewPage } of chunks) {
    const { referer = '' } = await request.allHeaders();
    if (beforeNewPage || referer.endsWith('/play/vialo')) chunksFromOldDocument.push(request.url());
  }
  expect(chunks.length, 'the new page loads its own chunks').toBeGreaterThan(0);
  expect(chunksFromOldDocument).toEqual([]);
  expect(failed).toEqual([]);
});
