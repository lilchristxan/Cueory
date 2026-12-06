import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { markPanelsSeen } from './clock';
import { openLabPanels } from './anatomy-lab-panels';

/**
 * The anatomy lab's study round (Task 178, redesign part 3): learn it / test it over the selected group,
 * with typed letter cells. Against the test fixture (?fixture), whose names are made up and are not anatomy: the first
 * group is "fixture cube A" then "fixture cube B".
 */

const URL = '/preview/anatomy-lab?fixture';
const axeTags = ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'];

async function openLab(page: Page) {
  await markPanelsSeen(page);
  await page.goto(URL);
  await page.getByRole('button', { name: 'open the anatomy lab' }).click();
  await openLabPanels(page);
  await expect(page.getByRole('button', { name: 'fixture cube A', exact: true })).toBeEnabled({ timeout: 20_000 });
}

const entry = (page: Page) => page.getByTestId('anatomy-study');
const side = (page: Page) => page.getByTestId('anatomy-study-side');
const cells = (page: Page) => page.getByTestId('anatomy-cells');
const feedback = (page: Page) => page.getByTestId('anatomy-study-feedback');

async function begin(page: Page, mode: 'learn it' | 'test it') {
  await page.getByRole('region', { name: 'structures' }).getByRole('button', { name: 'fixture cube A', exact: true }).click();
  await expect(entry(page)).toBeVisible();
  await entry(page).getByRole('button', { name: mode, exact: true }).click();
  await entry(page).getByRole('button', { name: /^begin/ }).click();
}

async function noSidewaysScroll(page: Page) {
  const width = page.viewportSize()!.width;
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
}

/** Types on the real keyboard, into the cells (they hold focus when a question starts). */
async function typeName(page: Page, text: string) {
  await expect(cells(page)).toBeFocused();
  await page.keyboard.type(text, { delay: 10 });
}

test.describe('anatomy lab study round', () => {
  test('the part card no longer carries a study panel, and keeps no sideways scroll', async ({ page }) => {
    await openLab(page);
    await expect(entry(page)).toHaveCount(0);
    await page.getByRole('region', { name: 'structures' }).getByRole('button', { name: 'fixture cube A', exact: true }).click();
    await expect(page.getByTestId('anatomy-card-id')).toBeAttached();
    await expect(entry(page)).toHaveCount(0);
    await expect(page.getByRole('button', { name: /^begin/ })).toHaveCount(0);
    const inspector = page.getByTestId('anatomy-inspector');
    expect(await inspector.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  });
});
