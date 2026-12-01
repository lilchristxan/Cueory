import { expect, test, type Page } from '@playwright/test';

/**
 * Anatomy lab declutter: the full-width search, the collapsed body systems tree and two-finger pan.
 * Against the test fixture (?fixture): shapes made in code, never anatomy.
 */

const URL = '/preview/anatomy-lab?fixture';

async function open(page: Page) {
  await page.goto(URL);
  await page.getByRole('button', { name: 'open the anatomy lab' }).click();
  await expect(page.locator('canvas')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId('anatomy-stage')).toBeVisible({ timeout: 20_000 });
}

test.describe('anatomy lab: search takes the whole top bar', () => {
  test('hides the other items while focused and brings them back on Escape and on blur', async ({ page }) => {
    await open(page);
    const bar = page.getByTestId('anatomy-topbar');
    const search = page.getByRole('searchbox', { name: 'find a structure' });
    const others = [
      page.getByRole('button', { name: 'leave the anatomy lab' }),
      page.getByRole('button', { name: 'more', exact: true }),
      page.getByRole('button', { name: 'keys' }),
    ];
    for (const item of others) await expect(item).toBeVisible();
    const before = (await search.boundingBox())!;

    await search.focus();
    await expect(bar).toHaveAttribute('data-search-open', 'true');
    for (const item of others) await expect(item).toBeHidden();
    await expect(bar.getByText('anatomy lab', { exact: true })).toBeHidden();
    const wide = (await search.boundingBox())!;
    expect(wide.width).toBeGreaterThan(before.width - 1);
    const barBox = (await bar.boundingBox())!;
    expect(wide.width).toBeGreaterThan(barBox.width - 80);
    expect(wide.height).toBeGreaterThanOrEqual(44);
    await search.fill('cube');
    await expect(search).toHaveValue('cube');

    await page.keyboard.press('Escape');
    await expect(bar).not.toHaveAttribute('data-search-open', 'true');
    for (const item of others) await expect(item).toBeVisible();
    await expect(page.locator('canvas')).toBeFocused();

    await search.focus();
    for (const item of others) await expect(item).toBeHidden();
    await page.mouse.click(5, (await page.viewportSize())!.height - 5);
    await expect(search).not.toBeFocused();
    for (const item of others) await expect(item).toBeVisible();
    // 44 px targets, no sideways scroll.
    for (const item of others) {
      const box = (await item.boundingBox())!;
      expect(box.height).toBeGreaterThanOrEqual(44);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual((await page.viewportSize())!.width);
  });
});

test.describe('anatomy lab: body systems tree', () => {
  test('starts with subgroups folded, opens level by level and gives each level its own look', async ({ page }) => {
    await open(page);
    const dock = page.getByRole('group', { name: 'panels' });
    const systems = dock.getByRole('button', { name: 'body systems', exact: true });
    if ((await systems.isVisible()) && (await systems.getAttribute('aria-expanded')) === 'false') await systems.click();
    const region = page.getByRole('region', { name: 'body systems' });
    const rows = region.locator('.lab-level-1 > button');
    if ((await rows.count()) > 0) {
      const current = region.locator('.lab-level-1 > button[aria-pressed="true"]');
      await expect(current).toHaveAttribute('aria-expanded', 'false');
      await expect(region.getByRole('region', { name: 'structures' })).toHaveCount(0);
      await current.click();
      await expect(current).toHaveAttribute('aria-expanded', 'true');
    }
    const groups = region.locator('.lab-level-2 > button');
    await expect(groups.first()).toBeVisible();
    await expect(groups.first()).toHaveAttribute('aria-expanded', 'false');
    await expect(region.locator('div:has(> .lab-level-2) > ul li:visible')).toHaveCount(0);
    await groups.first().click();
    await expect(groups.first()).toHaveAttribute('aria-expanded', 'true');
    await expect(region.locator('div:has(> .lab-level-2) > ul li:visible').first()).toBeVisible();

    // Each level is a step smaller and further in.
    const style = (selector: string) => region.locator(selector).first().evaluate((el) => {
      const cs = getComputedStyle(el);
      return { size: parseFloat(cs.fontSize), left: el.getBoundingClientRect().left };
    });
    const l2 = await style('.lab-level-2');
    const l3 = await style('div:has(> .lab-level-2) > ul');
    expect(l3.left).toBeGreaterThan(l2.left);
    expect(l3.size).toBeLessThan(l2.size);
    if ((await rows.count()) > 0) {
      const l1 = await region.locator('.lab-level-1 > button').first().evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
      expect(l1).toBeGreaterThan(l2.size);
      expect(l2.left).toBeGreaterThan((await rows.first().boundingBox())!.x);
    }
    // No wide letter spacing on the subgroup headings.
    expect(await groups.first().evaluate((el) => getComputedStyle(el).letterSpacing)).toMatch(/^(normal|0px)$/);
    // Search opens the matching groups again.
    await groups.first().click();
    await page.getByRole('searchbox', { name: 'find a structure' }).fill('cube');
    await expect(region.getByRole('button', { name: 'fixture cube A', exact: true })).toBeVisible();
  });
});

test.describe('anatomy lab: two-finger pan', () => {
  test('two fingers moving up pan the view', async ({ page, browserName }, info) => {
    test.skip(browserName !== 'chromium' || info.project.name !== 'phone', 'needs Chromium touch input through the DevTools protocol');
    await open(page);
    const canvas = page.locator('canvas');
    const box = (await canvas.boundingBox())!;
    const cx = Math.round(box.x + box.width / 2);
    const cy = Math.round(box.y + box.height / 2);
    const snapshot = () => canvas.screenshot().then((buffer) => buffer.toString('base64'));
    const before = await snapshot();
    const cdp = await page.context().newCDPSession(page);
    const touch = (type: 'touchStart' | 'touchEnd' | 'touchMove' | 'touchCancel', points: Array<{ x: number; y: number }>) =>
      cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map((p, id) => ({ ...p, id })) });
    await touch('touchStart', [{ x: cx - 30, y: cy }, { x: cx + 30, y: cy }]);
    for (let step = 1; step <= 10; step++) {
      await touch('touchMove', [{ x: cx - 30, y: cy - step * 8 }, { x: cx + 30, y: cy - step * 8 }]);
      await page.waitForTimeout(16);
    }
    await touch('touchEnd', []);
    await page.waitForTimeout(400);
    expect(await snapshot()).not.toBe(before);
  });
});
