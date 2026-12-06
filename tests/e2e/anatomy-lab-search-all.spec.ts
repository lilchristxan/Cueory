import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

/**
 * One search over every body system (Christian, 2026-12-05). Real BodyParts3D structures of the draft build, so these
 * run against the preview build with drafts on. The lab opens on the axial skeleton; "pineal gland" is a related name
 * (Uberon, generated into content/anatomy-synonyms) of the nervous system's "pineal body".
 */
const URL = '/preview/anatomy-lab?system=skeleton-axial';
const FIXTURE = '/preview/anatomy-lab?fixture&system=fixture';

async function openLab(page: Page, url = URL) {
  await page.goto(url);
  // The lab now opens on page load; wait for its stage instead of the removed cover button.
  await expect(page.getByTestId('anatomy-stage')).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('canvas').first()).toBeVisible({ timeout: 15_000 });
  // The lab hands the focus to the 3D view as it opens; search once it has settled, as a student would.
  await expect(page.getByText(/^loading /)).toHaveCount(0, { timeout: 60_000 });
  await expect(page.getByTestId('anatomy-stage')).toHaveAttribute('data-ready', 'true');
}

const searchButton = (page: Page) => page.getByRole('button', { name: 'search', exact: true });
const combo = (page: Page) => page.getByRole('combobox', { name: 'find a structure' });

test.describe('anatomy lab: search every body system', () => {
  test.setTimeout(90_000);
  test('a part of another system opens that system and is selected', async ({ page }) => {
    test.setTimeout(150_000);
    await openLab(page);
    await searchButton(page).click();
    await expect(combo(page)).toHaveAttribute('placeholder', 'search all structures');
    await combo(page).fill('pineal gland');
    const option = page.getByRole('option', { name: /pineal body \(pineal gland\).*brain and spinal cord/ });
    await expect(option).toBeVisible();
    await expect(page.getByRole('status').filter({ hasText: 'found' })).toHaveText(/\d+ structures? found/);
    await option.click();
    // The nervous system loads, then the part is selected, as a list row would select it.
    await expect(page.getByTestId('anatomy-announce')).toHaveText('selected pineal body', { timeout: 40_000 });
    await expect(page.getByRole('region', { name: 'pineal body' })).toBeVisible();
    await expect(combo(page)).toHaveCount(0);
    await expect(searchButton(page)).toBeFocused();
  });

  test('a part of the system on screen is chosen without reloading it, and nothing matches says so', async ({ page }) => {
    await openLab(page, FIXTURE);
    await searchButton(page).click();
    await combo(page).fill('zzzz');
    await expect(page.getByRole('status').filter({ hasText: 'no structures found' })).toBeAttached();
    await expect(page.getByRole('listbox')).toHaveCount(0);
    await combo(page).fill('cube b');
    await page.getByRole('option', { name: /^fixture cube B/ }).click();
    await expect(page.getByTestId('anatomy-announce')).toHaveText('selected fixture cube B');
    await expect(page.getByRole('region', { name: 'fixture cube B' })).toBeVisible();
  });

  test('works from the keyboard alone: arrows, Enter and Escape', async ({ page }) => {
    test.setTimeout(150_000);
    await openLab(page, FIXTURE);
    await searchButton(page).focus();
    await page.keyboard.press('Enter');
    await expect(combo(page)).toBeFocused();
    await page.keyboard.type('cube');
    await expect(page.getByRole('listbox')).toBeVisible();
    await expect(combo(page)).toHaveAttribute('aria-expanded', 'true');
    await expect(combo(page)).toHaveAttribute('aria-activedescendant', 'anatomy-search-result-0');
    await page.keyboard.press('ArrowDown');
    await expect(page.locator('#anatomy-search-result-1')).toHaveAttribute('aria-selected', 'true');
    await page.keyboard.press('ArrowUp');
    await page.keyboard.press('ArrowUp');
    // Up from the first row wraps to the last one: the active option is always one that exists.
    const last = (await page.getByRole('option').count()) - 1;
    await expect(page.locator(`#anatomy-search-result-${last}`)).toHaveAttribute('aria-selected', 'true');
    await page.keyboard.press('Escape');
    await expect(combo(page)).toHaveCount(0);
    await expect(searchButton(page)).toBeFocused();

    await page.keyboard.press('Enter');
    await expect(combo(page)).toBeFocused();
    // Escape keeps what was typed (as before); select it and type over it.
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.type('cube a');
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('anatomy-announce')).toHaveText('selected fixture cube A');
    await expect(searchButton(page)).toBeFocused();

    // A related name of a part in another system, still by keyboard: Enter picks the first result and opens its system.
    await page.keyboard.press('Enter');
    await expect(combo(page)).toBeFocused();
    await page.keyboard.type('mesencephalon');
    await expect(page.getByRole('option', { name: /midbrain \(mesencephalon\).*brain and spinal cord/ })).toBeVisible();
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('anatomy-announce')).toHaveText('selected midbrain', { timeout: 90_000 });
  });

  test('result rows are 44 px targets inside the screen, with no accessibility violations', async ({ page }) => {
    await openLab(page, FIXTURE);
    await searchButton(page).click();
    await combo(page).fill('fixture');
    const options = page.getByRole('option');
    await expect(options.first()).toBeVisible();
    const view = page.viewportSize()!;
    const box = (await page.getByRole('listbox').boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(view.width);
    const first = (await options.first().boundingBox())!;
    expect(first.height).toBeGreaterThanOrEqual(44);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    const result = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
    expect(result.violations).toEqual([]);
  });

  test('the visible credits name Uberon and link its licence', async ({ page }) => {
    await openLab(page);
    const systems = page.getByRole('group', { name: 'panels' }).getByRole('button', { name: 'body systems', exact: true });
    if ((await systems.getAttribute('aria-expanded')) === 'false') await systems.click();
    const credits = page.getByTestId('anatomy-credits');
    await expect(credits).toBeVisible();
    await expect(credits).toContainText('Related names: Uberon (Mungall et al., 2012), CC BY 3.0');
    await expect(credits.getByRole('link', { name: 'CC BY 3.0' })).toHaveAttribute('href', 'https://creativecommons.org/licenses/by/3.0/');
    await expect(credits.getByRole('link', { name: 'Uberon' })).toHaveAttribute('href', 'https://github.com/obophenotype/uberon');
  });

  test('the test fixture is only searchable when the address asks for it', async ({ page }) => {
    await openLab(page, URL);
    await searchButton(page).click();
    await combo(page).fill('fixture cube');
    await expect(page.getByRole('option')).toHaveCount(0);
  });
});
