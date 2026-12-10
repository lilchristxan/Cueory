import { expect, test, type Page } from '@playwright/test';
import { markPanelsSeen } from './clock';
import { openLabPanels } from './anatomy-lab-panels';

/**
 * Every lab button that opens, shows, starts or changes something is a true toggle: the second press undoes the first.
 * Against the test fixture (?fixture): shapes made in code, never anatomy.
 */

const URL = '/preview/anatomy-lab?fixture';

async function openLab(page: Page, panels = true) {
  await markPanelsSeen(page);
  await page.goto(URL);
  if (panels) await openLabPanels(page);
  else await expect(page.getByTestId('anatomy-stage')).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('canvas').first()).toBeVisible();
}

async function select(page: Page, name: string) {
  await page.getByRole('region', { name: 'structures' }).getByRole('button', { name, exact: true }).click();
}

const actions = (page: Page) => page.getByRole('group', { name: 'actions for the selected structure' });
const button = (page: Page, name: string) => actions(page).getByRole('button', { name, exact: true });

test.describe('anatomy lab toggles', () => {
  test('isolate: second press brings the others back', async ({ page }) => {
    await openLab(page);
    await select(page, 'fixture cube A');
    const isolate = button(page, 'isolate');
    await expect(isolate).toHaveAttribute('aria-pressed', 'false');
    await isolate.click();
    await expect(isolate).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('button', { name: 'show fixture cube B', exact: true })).toBeVisible();
    await isolate.click();
    await expect(isolate).toHaveAttribute('aria-pressed', 'false');
    await expect(page.getByRole('button', { name: 'hide fixture cube B', exact: true })).toBeVisible();
  });

  test('isolate restores what was hidden before it, and hiding the part meanwhile leaves no stale state', async ({ page }) => {
    await openLab(page);
    await page.getByRole('button', { name: 'hide fixture cube B', exact: true }).click();
    await select(page, 'fixture cube A');
    const isolate = button(page, 'isolate');
    await isolate.click();
    await expect(isolate).toHaveAttribute('aria-pressed', 'true');
    // Hiding the isolated part leaves nothing isolated.
    await button(page, 'hide').click();
    await expect(isolate).toHaveAttribute('aria-pressed', 'false');
    await button(page, 'show').click();
    await expect(isolate).toHaveAttribute('aria-pressed', 'true');
    await isolate.click();
    await expect(page.getByRole('button', { name: 'show fixture cube B', exact: true })).toBeVisible();
    await expect(button(page, 'hide')).toBeVisible();
  });

  test('hide and fade flip back on the second press', async ({ page }) => {
    await openLab(page);
    await select(page, 'fixture cube A');
    await button(page, 'hide').click();
    await expect(button(page, 'show')).toBeVisible();
    await expect(page.getByRole('button', { name: 'show fixture cube A', exact: true })).toBeVisible();
    await button(page, 'show').click();
    await expect(page.getByRole('button', { name: 'hide fixture cube A', exact: true })).toBeVisible();
    const fade = button(page, 'fade this');
    await fade.click();
    await expect(button(page, 'unfade')).toHaveAttribute('aria-pressed', 'true');
    await button(page, 'unfade').click();
    await expect(button(page, 'fade this')).toHaveAttribute('aria-pressed', 'false');
  });

  test('show nearby collapses back on the second press', async ({ page }) => {
    await openLab(page);
    await page.getByRole('button', { name: 'hide fixture cube B', exact: true }).click();
    await select(page, 'fixture cube A');
    const nearby = button(page, 'show nearby');
    await expect(nearby).toHaveAttribute('aria-pressed', 'false');
    await nearby.click();
    await expect(nearby).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('button', { name: 'hide fixture cube B', exact: true })).toBeVisible();
    await nearby.click();
    await expect(nearby).toHaveAttribute('aria-pressed', 'false');
    await expect(page.getByRole('button', { name: 'show fixture cube B', exact: true })).toBeVisible();
  });

  test('say it stops speaking on the second press', async ({ page }) => {
    await page.addInitScript(() => {
      const w = window as unknown as { __said: string[]; __cancels: number; SpeechSynthesisUtterance: unknown };
      w.__said = []; w.__cancels = 0;
      w.SpeechSynthesisUtterance = class { text: string; lang = ''; rate = 1; voice = null; constructor(t: string) { this.text = t; } };
      Object.defineProperty(window, 'speechSynthesis', {
        configurable: true,
        value: { speaking: false, pending: false, paused: false, getVoices: () => [], cancel() { w.__cancels += 1; }, resume() {}, speak(u: { text: string }) { w.__said.push(u.text); } },
      });
    });
    await openLab(page);
    await select(page, 'fixture cube A');
    const say = button(page, 'say it');
    await expect(say).toHaveAttribute('aria-pressed', 'false');
    await say.click();
    await expect(say).toHaveAttribute('aria-pressed', 'true');
    const before = await page.evaluate(() => (window as unknown as { __cancels: number }).__cancels);
    await say.click();
    await expect(say).toHaveAttribute('aria-pressed', 'false');
    expect(await page.evaluate(() => (window as unknown as { __cancels: number }).__cancels)).toBeGreaterThan(before);
    expect(await page.evaluate(() => (window as unknown as { __said: string[] }).__said)).toEqual(['fixture cube A']);
  });

  test('focus on selected and reset view return to the view before', async ({ page }) => {
    await openLab(page);
    await select(page, 'fixture cube A');
    const focus = page.getByRole('button', { name: 'focus on selected', exact: true });
    await expect(focus).toHaveAttribute('aria-pressed', 'false');
    await focus.click();
    await expect(focus).toHaveAttribute('aria-pressed', 'true');
    await focus.click();
    await expect(focus).toHaveAttribute('aria-pressed', 'false');
    const reset = page.getByRole('button', { name: 'reset view', exact: true });
    await reset.click();
    await expect(reset).toHaveAttribute('aria-pressed', 'true');
    await reset.click();
    await expect(reset).toHaveAttribute('aria-pressed', 'false');
    // Any other camera change forgets the memory.
    await focus.click();
    await expect(focus).toHaveAttribute('aria-pressed', 'true');
    await page.getByRole('button', { name: 'zoom in', exact: true }).click();
    await page.locator('canvas').first().focus();
    await page.keyboard.press('ArrowLeft');
    await expect(focus).toHaveAttribute('aria-pressed', 'false');
  });

  test('search and settings close when pressed again, and Escape closes them', async ({ page }) => {
    await openLab(page, false);
    const search = page.getByRole('button', { name: 'search', exact: true });
    await search.click();
    const field = page.getByRole('combobox', { name: 'find a structure' });
    await expect(field).toBeVisible();
    await expect(search).toHaveAttribute('aria-pressed', 'true');
    await search.click();
    await expect(field).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'search', exact: true })).toHaveAttribute('aria-pressed', 'false');
    await page.getByRole('button', { name: 'search', exact: true }).click();
    // Focus leaving the search bar closes it too. The lab puts the keyboard in the box a moment after it opens, so
    // wait for it: focus that has not arrived cannot leave.
    await expect(page.getByRole('combobox', { name: 'find a structure' })).toBeFocused();
    await page.getByRole('combobox', { name: 'find a structure' }).blur();
    await expect(page.getByRole('combobox', { name: 'find a structure' })).toHaveCount(0);
    await page.getByRole('button', { name: 'search', exact: true }).click();
    await page.getByRole('combobox', { name: 'find a structure' }).press('Escape');
    await expect(page.getByRole('combobox', { name: 'find a structure' })).toHaveCount(0);

    const settings = page.getByRole('button', { name: 'settings', exact: true });
    await expect(settings).toHaveAttribute('aria-expanded', 'false');
    await settings.click();
    await expect(settings).toHaveAttribute('aria-expanded', 'true');
    await expect(settings).toHaveAttribute('aria-controls', 'lab-more');
    await settings.click();
    await expect(settings).toHaveAttribute('aria-expanded', 'false');
    await settings.click();
    await page.getByTestId('anatomy-more').getByRole('button', { name: 'close settings' }).focus();
    await page.keyboard.press('Escape');
    await expect(settings).toHaveAttribute('aria-expanded', 'false');
    await expect(settings).toBeFocused();
  });

  test('the controls panel (remote) closes when its button is pressed again, and on Escape', async ({ page }) => {
    await openLab(page, false);
    const dock = page.getByRole('group', { name: 'panels' });
    const controls = dock.getByRole('button', { name: 'controls', exact: true });
    test.skip(!(await controls.isVisible()), 'the controls button lives in the dock');
    const state = await controls.getAttribute('aria-expanded');
    if (state === 'false') await controls.click();
    await expect(controls).toHaveAttribute('aria-expanded', 'true');
    await controls.click();
    await expect(controls).toHaveAttribute('aria-expanded', 'false');
    await controls.click();
    await page.getByRole('button', { name: 'tilt up', exact: true }).focus();
    await page.keyboard.press('Escape');
    await expect(controls).toHaveAttribute('aria-expanded', 'false');
    await expect(controls).toBeFocused();
  });

  test('the remote minimise button flips and keeps focus', async ({ page }) => {
    await openLab(page, false);
    const dock = page.getByRole('group', { name: 'panels' });
    const controls = dock.getByRole('button', { name: 'controls', exact: true });
    if ((await controls.isVisible()) && (await controls.getAttribute('aria-expanded')) === 'false') await controls.click();
    const min = page.getByTestId('anatomy-remote-min');
    test.skip(!(await min.isVisible()), 'the minimise button is for narrow screens');
    await expect(min).toHaveAttribute('aria-expanded', 'true');
    await min.click();
    await expect(min).toHaveAttribute('aria-expanded', 'false');
    await expect(min).toBeFocused();
    await min.click();
    await expect(min).toHaveAttribute('aria-expanded', 'true');
  });

  test('the top bar model-only button toggles', async ({ page }) => {
    await openLab(page, false);
    const modelOnly = page.getByTestId('anatomy-focus');
    test.skip(!(await modelOnly.isVisible()), 'model only is a desktop button');
    await expect(modelOnly).toHaveAttribute('aria-pressed', 'false');
    await modelOnly.click();
    await expect(modelOnly).toHaveAttribute('aria-pressed', 'true');
    await modelOnly.click();
    await expect(modelOnly).toHaveAttribute('aria-pressed', 'false');
  });

  test('Space and Enter toggle, and focus stays on the button', async ({ page }) => {
    await openLab(page);
    await select(page, 'fixture cube A');
    const isolate = button(page, 'isolate');
    await isolate.focus();
    await page.keyboard.press('Space');
    await expect(isolate).toHaveAttribute('aria-pressed', 'true');
    await expect(isolate).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(isolate).toHaveAttribute('aria-pressed', 'false');
    await expect(isolate).toBeFocused();
    const nearby = button(page, 'show nearby');
    await nearby.focus();
    await page.keyboard.press('Enter');
    await expect(nearby).toHaveAttribute('aria-pressed', 'true');
    await expect(nearby).toBeFocused();
    await page.keyboard.press('Space');
    await expect(nearby).toHaveAttribute('aria-pressed', 'false');
  });

  test('the flag link opens the form, and Escape or a tap outside closes it without sending', async ({ page }) => {
    const sent: string[] = [];
    page.on('request', request => { if (/\/rest\/v1\/rpc\/submit_flag|^mailto:/.test(request.url())) sent.push(request.url()); });
    page.on('framenavigated', frame => { if (frame.url().startsWith('mailto:')) sent.push(frame.url()); });
    await openLab(page);
    await select(page, 'fixture cube A');
    const flag = actions(page).getByRole('link', { name: 'flag or comment' });
    const form = page.getByTestId('flag-form');
    test.skip((await form.count()) === 0, 'no flag form on this page');
    const dialog = page.getByTestId('flag-dialog');
    await flag.click();
    await expect(flag).toHaveAttribute('aria-expanded', 'true');
    await expect(dialog).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(flag).toHaveAttribute('aria-expanded', 'false');
    await expect(dialog).toHaveCount(0);
    await expect(flag).toBeFocused();
    await flag.click();
    await expect(flag).toHaveAttribute('aria-expanded', 'true');
    await expect(dialog).toBeVisible();
    const box = (await dialog.boundingBox())!;
    const view = page.viewportSize()!;
    // A point on the dimmed area: outside the dialog's box, inside the window.
    const x = box.x > 4 ? box.x / 2 : (box.x + box.width + view.width) / 2;
    await page.mouse.click(x, view.height - 4);
    await expect(flag).toHaveAttribute('aria-expanded', 'false');
    await expect(dialog).toHaveCount(0);
    await expect(flag).toBeFocused();
    expect(sent).toEqual([]);
  });

  test('no bookmark button while signed out, and nothing is saved', async ({ page }) => {
    await openLab(page);
    await select(page, 'fixture cube A');
    await expect(button(page, 'bookmark')).toHaveCount(0);
    expect(await page.evaluate(() => localStorage.getItem('cueory-anatomy-bookmarks'))).toBeNull();
  });
});
