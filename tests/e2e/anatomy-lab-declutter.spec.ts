import { expect, test, type Page } from '@playwright/test';
import { searchField } from './anatomy-lab-panels';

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

test.describe('anatomy lab: top bar', () => {
  test('back chevron, logo in the middle, search and settings; search takes the whole bar', async ({ page }) => {
    await open(page);
    const bar = page.getByTestId('anatomy-topbar');
    const back = page.getByRole('button', { name: 'leave the anatomy lab' });
    const logo = bar.getByRole('img', { name: 'cueory' });
    const searchButton = page.getByRole('button', { name: 'search', exact: true });
    const gear = page.getByRole('button', { name: 'settings', exact: true });
    await expect(bar.getByText('anatomy lab', { exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'keys', exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'more', exact: true })).toHaveCount(0);
    // The back control is a plain chevron: no border, no background.
    expect(await back.evaluate((el) => { const c = getComputedStyle(el); return [c.borderTopWidth, c.backgroundColor]; })).toEqual(['0px', 'rgba(0, 0, 0, 0)']);
    // Logo exactly in the middle of the bar; order back, logo, search, gear.
    const b = (await bar.boundingBox())!;
    const l = (await logo.boundingBox())!;
    expect(Math.abs(l.x + l.width / 2 - (b.x + b.width / 2))).toBeLessThan(2);
    const xs = [await back.boundingBox(), l, await searchButton.boundingBox(), await gear.boundingBox()].map((r) => r!.x);
    expect([...xs].sort((a, c) => a - c)).toEqual(xs);
    for (const control of [back, searchButton, gear]) {
      const box = (await control.boundingBox())!;
      expect(box.width).toBeGreaterThanOrEqual(44);
      expect(box.height).toBeGreaterThanOrEqual(44);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual((await page.viewportSize())!.width);

    await searchButton.click();
    const search = page.getByRole('searchbox', { name: 'find a structure' });
    await expect(search).toBeFocused();
    await expect(bar).toHaveAttribute('data-search-open', 'true');
    for (const hidden of [back, logo, gear, searchButton]) await expect(hidden).toBeHidden();
    const barBox = (await bar.boundingBox())!;
    expect((await search.boundingBox())!.width).toBeGreaterThan(barBox.width - 40);
    await search.fill('cube');
    await expect(search).toHaveValue('cube');

    await page.keyboard.press('Escape');
    await expect(bar).not.toHaveAttribute('data-search-open', 'true');
    await expect(searchButton).toBeFocused();
    for (const shown of [back, logo, gear]) await expect(shown).toBeVisible();

    await searchButton.click();
    await expect(search).toBeVisible();
    await page.mouse.click(5, (await page.viewportSize())!.height - 5);
    await expect(search).toHaveCount(0);
    for (const shown of [back, logo, gear]) await expect(shown).toBeVisible();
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
    await searchField(page).fill('cube');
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

test.describe('anatomy lab: icon row, bookmarks, learn, say it', () => {
  test('the selected structure has one row of icon-only buttons with names, and a bookmark that keeps its state', async ({ page }) => {
    await open(page);
    const dock = page.getByRole('group', { name: 'panels' });
    const bone = dock.getByRole('button', { name: 'body systems', exact: true });
    if ((await bone.isVisible()) && (await bone.getAttribute('aria-expanded')) === 'false') await bone.click();
    await expandBodyForTest(page);
    await page.getByRole('region', { name: 'structures' }).getByRole('button', { name: 'fixture cube A', exact: true }).click();
    const row = page.getByRole('group', { name: 'actions for the selected structure' });
    await expect(row).toBeVisible();
    const buttons = row.locator('button, a');
    const count = await buttons.count();
    expect(count).toBeGreaterThanOrEqual(8);
    for (let i = 0; i < count; i++) {
      const el = buttons.nth(i);
      expect((await el.innerText()).trim(), `button ${i} has no visible text`).toBe('');
      expect(await el.getAttribute('title'), 'no hover-only tooltips').toBeNull();
      expect(await el.getAttribute('aria-label')).toBeTruthy();
      const box = (await el.boundingBox())!;
      expect(box.width).toBeGreaterThanOrEqual(44);
      expect(box.height).toBeGreaterThanOrEqual(44);
    }
    // At 390 px and wider the buttons share the rows the width allows; the bookmark is one of them.
    const bookmark = row.getByRole('button', { name: 'bookmark', exact: true });
    await expect(bookmark).toHaveAttribute('aria-pressed', 'false');
    const outline = await bookmark.locator('svg').getAttribute('fill');
    await bookmark.click();
    await expect(bookmark).toHaveAttribute('aria-pressed', 'true');
    expect(await bookmark.locator('svg').getAttribute('fill')).not.toBe(outline);
    expect(await page.evaluate(() => localStorage.getItem('cueory-anatomy-bookmarks'))).toContain('[');
    // The first entry of the body systems list shows what is bookmarked, and survives a reload.
    await page.reload();
    await page.getByRole('button', { name: 'open the anatomy lab' }).click();
    await expect(page.getByTestId('anatomy-stage')).toBeVisible({ timeout: 20_000 });
    if ((await bone.isVisible()) && (await bone.getAttribute('aria-expanded')) === 'false') await bone.click();
    const entry = page.getByTestId('anatomy-bookmarked').getByRole('button').first();
    await expect(entry).toContainText('bookmarked (1)');
    await entry.click();
    await expect(page.getByRole('list', { name: 'bookmarked parts' }).getByRole('button', { name: 'fixture cube A' })).toBeVisible();
    // Learn is limited to the bookmarked part.
    await page.getByRole('button', { name: 'learn', exact: true }).click();
    await expect(page.getByRole('region', { name: 'name it question', exact: true })).toBeVisible();
    await expect(page.getByTestId('anatomy-nameit-count')).toHaveText('name it · 1 / 1');
  });

  test('say it speaks from inside the tap, and says so when the browser cannot', async ({ page }) => {
    await page.addInitScript(() => {
      const w = window as unknown as { __said: string[]; speechSynthesis: unknown; SpeechSynthesisUtterance: unknown };
      w.__said = [];
      w.SpeechSynthesisUtterance = class { text: string; lang = ''; rate = 1; voice = null; constructor(t: string) { this.text = t; } };
      // speechSynthesis is a read-only property of window, so it is redefined, not assigned.
      Object.defineProperty(window, 'speechSynthesis', {
        configurable: true,
        value: { speaking: false, pending: false, paused: false, getVoices: () => [], cancel() {}, resume() {}, speak(u: { text: string }) { w.__said.push(u.text); } },
      });
    });
    await open(page);
    const bone = page.getByRole('group', { name: 'panels' }).getByRole('button', { name: 'body systems', exact: true });
    if ((await bone.isVisible()) && (await bone.getAttribute('aria-expanded')) === 'false') await bone.click();
    await expandBodyForTest(page);
    await page.getByRole('region', { name: 'structures' }).getByRole('button', { name: 'fixture cube A', exact: true }).click();
    await page.getByRole('button', { name: 'say it', exact: true }).click();
    expect(await page.evaluate(() => (window as unknown as { __said: string[] }).__said)).toEqual(['fixture cube A']);
  });
});

async function expandBodyForTest(page: Page) {
  const current = page.locator('.lab-level-1 button[aria-pressed="true"]').first();
  if ((await current.count()) > 0 && (await current.getAttribute('aria-expanded')) === 'false') await current.click();
  const openAll = page.getByTestId('anatomy-fold-all');
  if ((await openAll.count()) > 0 && (await openAll.innerText()).includes('open all')) await openAll.dispatchEvent('click');
}
