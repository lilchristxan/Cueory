import { createHash } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import { expandBodySystem, openLabPanels } from './anatomy-lab-panels';
import { markPanelsSeen } from './clock';
import { pointerTrace, startPointerTrace } from './pointer-trace';
import { sizeOf } from './projects';

/**
 * The open anatomy lab is the whole page (Christian, 2026-11-27): it fills the window edge to edge, the site's header,
 * footer and the page's own heading are hidden and take no focus, the top bar is pinned to the top edge, and one
 * button leaves the lab again. Against the test fixture (?fixture); nothing here depends on a structure's name.
 */

const LAB_FIXTURE_ROUTE = '/preview/anatomy-lab?fixture';

async function openLab(page: Page) {
  await markPanelsSeen(page);
  await page.goto(LAB_FIXTURE_ROUTE);
  await expect(page.getByTestId('anatomy-stage')).toBeVisible({ timeout: 20_000 });
  // The slider is on screen at every size and comes alive with the model (labels now sits in the controls box).
  await expect(page.getByRole('slider', { name: /spread structures apart/ })).toBeEnabled({ timeout: 20_000 });
}

/** The controls start closed on desktop (the study panel needs the room): open them with the remote icon. */
async function openControls(page: Page) {
  const remote = page.getByRole('group', { name: 'panels' }).getByRole('button', { name: 'controls', exact: true });
  if ((await remote.getAttribute('aria-expanded')) === 'false') await remote.click();
}

type Box = { x: number; y: number; width: number; height: number };

/** How many square pixels two boxes share. */
function overlap(a: Box, b: Box): number {
  const width = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const height = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  return width > 0 && height > 0 ? width * height : 0;
}

/**
 * The largest part of the 3D view that is inside the window and that a floating box does not cover: the whole view
 * when the box is elsewhere (phone and tablet, where the controls sit under the view), otherwise the strip beside,
 * above or below the box.
 */
function viewClearOf(view: Box, cover: Box, viewport: { width: number; height: number }): Box {
  const x0 = Math.max(view.x, 0);
  const y0 = Math.max(view.y, 0);
  const x1 = Math.min(view.x + view.width, viewport.width);
  const y1 = Math.min(view.y + view.height, viewport.height);
  const strip = (left: number, top: number, right: number, bottom: number): Box => ({
    x: left, y: top, width: Math.max(right - left, 0), height: Math.max(bottom - top, 0),
  });
  const whole = strip(x0, y0, x1, y1);
  if (overlap(whole, cover) === 0) return whole;
  const clear = [
    strip(x0, y0, Math.min(cover.x, x1), y1), // left of the box
    strip(Math.max(cover.x + cover.width, x0), y0, x1, y1), // right of it
    strip(x0, y0, x1, Math.min(cover.y, y1)), // above it
    strip(x0, Math.max(cover.y + cover.height, y0), x1, y1), // below it
  ];
  return clear.reduce((best, next) => (next.width * next.height > best.width * best.height ? next : best));
}

test.describe('anatomy lab: full page', () => {
  test('the lab fills the window and nothing else on the page shows or takes focus', async ({ page }) => {
    await openLab(page);
    const viewport = page.viewportSize()!;
    const box = (await page.getByTestId('anatomy-page').boundingBox())!;
    expect(Math.round(box.x)).toBe(0);
    expect(Math.round(box.y)).toBe(0);
    expect(Math.round(box.width)).toBe(viewport.width);
    expect(Math.round(box.height)).toBe(viewport.height);
    await expect(page.locator('[data-site-footer]')).toBeHidden();
    await expect(page.getByRole('heading', { level: 1, name: 'anatomy lab' })).toBeHidden();
    await expect(page.getByRole('button', { name: 'start text name it', exact: true })).toBeHidden();
    // The lab's own top edge starts at the top of the window: no site header above it.
    const lab = (await page.getByTestId('anatomy-lab').boundingBox())!;
    expect(Math.round(lab.y)).toBe(0);
    // The window itself never scrolls, sideways or down: the lab scrolls inside itself when it must.
    const scroll = await page.evaluate(() => ({
      pageWidth: document.documentElement.scrollWidth,
      labWidth: document.querySelector('[data-testid="anatomy-page"]')!.scrollWidth,
      overflow: getComputedStyle(document.documentElement).overflowY,
    }));
    expect(scroll.pageWidth).toBeLessThanOrEqual(viewport.width);
    expect(scroll.labWidth).toBeLessThanOrEqual(viewport.width);
    expect(scroll.overflow).toBe('hidden');
    // Every focus stop is inside the lab, except the page's skip link, which stays the first Tab stop and lands on
    // <main> (past the last one, focus rests on the page itself, never on hidden chrome).
    for (let i = 0; i < 30; i += 1) {
      await page.keyboard.press('Tab');
      const where = await page.evaluate(() => {
        const active = document.activeElement;
        if (!active || active === document.body) return 'page';
        if (active.matches('a[href="#main"]')) return 'skip';
        return active.closest('[data-testid="anatomy-page"]') ? 'lab' : 'outside';
      });
      expect(where).not.toBe('outside');
    }
    // The skip link is first in the order and moves the student to <main>, which holds the lab.
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.goto(page.url());
    await page.keyboard.press('Tab');
    const skip = page.getByRole('link', { name: 'skip to content' });
    await expect(skip).toBeFocused();
    await expect(skip).toBeVisible();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/#main$/);
    await expect(page.locator('main#main').getByTestId('anatomy-page')).toBeVisible({ timeout: 20_000 });
  });

  test('the credits sit at the bottom of the body systems box and in settings', async ({ page }) => {
    await openLab(page);
    const systems = page.getByRole('group', { name: 'panels' }).getByRole('button', { name: 'body systems', exact: true });
    if ((await systems.isVisible()) && (await systems.getAttribute('aria-expanded')) === 'false') await systems.click();
    const box = page.getByRole('region', { name: 'body systems' });
    await expect(box.getByTestId('anatomy-credits')).toBeVisible();
    const boxText = await box.getByTestId('anatomy-credits').innerText();
    expect(boxText.trim().length).toBeGreaterThan(0);
    await page.getByRole('button', { name: 'settings', exact: true }).click();
    await expect(page.getByTestId('anatomy-credits-help')).toBeVisible();
    expect(await page.getByTestId('anatomy-credits-help').innerText()).toBe(boxText);
  });

  test('"model only" clears the side panels on desktop and brings them back', async ({ page }, testInfo) => {
    test.skip(sizeOf(testInfo) !== 'desktop', 'below the desktop width the side panels are closed until asked for');
    await openLab(page);
    const focus = page.getByTestId('anatomy-focus');
    await openControls(page);
    await expect(page.getByTestId('anatomy-rail')).toBeVisible();
    await expect(page.getByTestId('anatomy-inspector')).toBeVisible();
    await focus.click();
    await expect(focus).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('anatomy-rail')).toBeHidden();
    await expect(page.getByTestId('anatomy-inspector')).toBeHidden();
    await expect(page.getByRole('button', { name: 'labels', exact: true })).toBeVisible();
    await focus.click();
    await expect(focus).toHaveAttribute('aria-pressed', 'false');
    await expect(page.getByTestId('anatomy-rail')).toBeVisible();
    // The controls stay through "model only": they are how the model is turned.
    await expect(page.getByRole('button', { name: 'show all' })).toBeVisible();
  });

  test('more opens the other tools in view, and its close button shuts them', async ({ page }) => {
    await openLab(page);
    await page.getByRole('button', { name: 'settings', exact: true }).click();
    const more = page.getByTestId('anatomy-more');
    await expect(more).toBeVisible();
    await expect(more.getByRole('heading', { name: 'settings' })).toBeInViewport();
    await page.getByTestId('anatomy-more-close').click();
    await expect(more).toBeHidden();
  });

  test('the back button leaves the lab: the header and footer come back', async ({ page }) => {
    await openLab(page);
    const exit = page.getByRole('button', { name: 'leave the anatomy lab' });
    const size = (await exit.boundingBox())!;
    expect(size.width).toBeGreaterThanOrEqual(44);
    expect(size.height).toBeGreaterThanOrEqual(44);
    await exit.click();
    await expect(page.getByTestId('anatomy-page')).toHaveCount(0, { timeout: 15_000 });
    // There is no cover to return to: leaving takes the student back to where they came from (the home page here).
    await expect(page).toHaveURL(/\/$/);
    await expect(page.locator('[data-site-footer]')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.classList.contains('lab-open'))).toBe(false);
  });

  test('the back button returns to a same-origin referrer', async ({ page }) => {
    await markPanelsSeen(page);
    await page.goto('/privacy');
    await page.evaluate(() => {
      const link = document.createElement('a');
      link.href = '/preview/anatomy-lab?fixture';
      link.dataset.testid = 'open-anatomy-lab-from-privacy';
      link.textContent = 'open the anatomy lab';
      document.body.append(link);
    });
    await Promise.all([
      page.waitForURL((url) => url.pathname === '/preview/anatomy-lab' && url.search === '?fixture'),
      page.getByTestId('open-anatomy-lab-from-privacy').click(),
    ]);
    await expect(page.getByTestId('anatomy-stage')).toBeVisible({ timeout: 20_000 });
    expect(await page.evaluate(() => new globalThis.URL(document.referrer).origin)).toBe(await page.evaluate(() => location.origin));

    // The layout skip link adds a same-document fragment entry. Leave must still
    // return to the original page rather than only undoing that fragment.
    const skip = page.getByRole('link', { name: 'skip to content' });
    // Wait until the lab has settled, then use the skip link (its place first in the Tab order
    // is asserted by a11y-sweep.spec.ts, so it is focused directly here; this test is about what Leave does next).
    await expect(page.getByTestId('anatomy-stage')).toHaveAttribute('data-ready', 'true', { timeout: 15_000 });
    await skip.focus();
    await expect(skip).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/#main$/);

    await page.getByRole('button', { name: 'leave the anatomy lab' }).click();
    await expect(page).toHaveURL(/\/privacy$/);
    await expect(page.locator('[data-site-footer]')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.classList.contains('lab-open'))).toBe(false);
  });
});

test.describe('anatomy lab: the view remote, the stage and the tree', () => {
  test('a real body system starts out turning, and the play button in the arrows stops and starts it', async ({ page }) => {
    await markPanelsSeen(page);
    await page.goto('/preview/anatomy-lab');
    await expect(page.getByTestId('anatomy-stage')).toBeVisible({ timeout: 20_000 });
    const drawer = page.getByRole('group', { name: 'panels' }).getByRole('button', { name: 'controls', exact: true });
    if ((await drawer.isVisible()) && (await drawer.getAttribute('aria-expanded')) === 'false') await drawer.click();
    const spin = page.getByRole('button', { name: 'turn the model by itself', exact: true });
    await expect(spin).toBeEnabled({ timeout: 30_000 });
    await expect(spin).toHaveAttribute('aria-pressed', 'true');
    const box = (await spin.boundingBox())!;
    expect(box.width).toBeGreaterThanOrEqual(44);
    expect(box.height).toBeGreaterThanOrEqual(44);
    await spin.click();
    await expect(spin).toHaveAttribute('aria-pressed', 'false');
    await spin.click();
    await expect(spin).toHaveAttribute('aria-pressed', 'true');
    // Asking for a set view stops the turning.
    await page.getByRole('button', { name: 'anterior view', exact: true }).click();
    await expect(spin).toHaveAttribute('aria-pressed', 'false');
    // Turning reduced motion on while it turns stops it too, and the button says so.
    await spin.click();
    await expect(spin).toHaveAttribute('aria-pressed', 'true');
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await expect(spin).toHaveAttribute('aria-pressed', 'false');
  });

  test('with reduced motion the model starts still', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await markPanelsSeen(page);
    await page.goto('/preview/anatomy-lab');
    await expect(page.getByTestId('anatomy-stage')).toBeVisible({ timeout: 20_000 });
    const drawer = page.getByRole('group', { name: 'panels' }).getByRole('button', { name: 'controls', exact: true });
    if ((await drawer.isVisible()) && (await drawer.getAttribute('aria-expanded')) === 'false') await drawer.click();
    const spin = page.getByRole('button', { name: 'turn the model by itself', exact: true });
    await expect(spin).toBeEnabled({ timeout: 30_000 });
    await expect(spin).toHaveAttribute('aria-pressed', 'false');
  });

  test('printing puts the full-page lab back into the page flow, so a long worksheet is not clipped', async ({ page }) => {
    await markPanelsSeen(page);
    await page.goto('/preview/anatomy-lab');
    const lab = page.getByTestId('anatomy-page');
    await expect(lab).toBeVisible({ timeout: 20_000 });
    expect(await lab.evaluate((el) => getComputedStyle(el).position)).toBe('fixed');
    await page.emulateMedia({ media: 'print' });
    expect(await lab.evaluate((el) => [getComputedStyle(el).position, getComputedStyle(el).overflowY])).toEqual(['static', 'visible']);
    expect(await page.evaluate(() => getComputedStyle(document.documentElement).overflowY)).toBe('visible');
  });

  test('the black / white switch changes the stage, and keeps the panels brown', async ({ page }) => {
    await openLab(page);
    const orientation = page.getByRole('group', { name: 'panels' }).getByRole('button', { name: 'controls', exact: true });
    if ((await orientation.isVisible()) && (await orientation.getAttribute('aria-expanded')) === 'false') await orientation.click();
    const stage = () => page.getByTestId('anatomy-lab').evaluate((lab) => getComputedStyle(lab).backgroundColor);
    const bar = () => page.locator('.lab-topbar').evaluate((strip) => getComputedStyle(strip).backgroundColor);
    const choices = page.getByRole('group', { name: 'background' });
    await expect(choices.getByRole('button', { name: 'black' })).toHaveAttribute('aria-pressed', 'true');
    expect(await stage()).toBe('rgb(28, 25, 23)');
    const brown = await bar();
    await choices.getByRole('button', { name: 'white' }).click();
    await expect(choices.getByRole('button', { name: 'white' })).toHaveAttribute('aria-pressed', 'true');
    expect(await stage()).toBe('rgb(249, 245, 239)');
    expect(await bar()).toBe(brown);
    // Notes written straight on the stage are dark on white. Whether a note shows depends on the model, so the
    // rule itself is checked with a probe carrying the notes' class.
    const noteColour = await page.getByTestId('anatomy-lab').evaluate((lab) => {
      const probe = document.createElement('p');
      probe.className = 'lab-stage-note';
      lab.append(probe);
      const colour = getComputedStyle(probe).color;
      probe.remove();
      return colour;
    });
    expect(noteColour).toBe('rgb(28, 25, 23)');
    // A saved picture takes the white stage's colours too: an Ivory page with dark text.
    const picture = () => page.getByTestId('anatomy-lab').evaluate((lab) => {
      const style = getComputedStyle(lab);
      return [style.getPropertyValue('--lab-picture-page').trim(), style.getPropertyValue('--lab-picture-ink').trim()];
    });
    expect(await picture()).toEqual(['#f9f5ef', '#1c1917']);
    await choices.getByRole('button', { name: 'black' }).click();
    expect(await stage()).toBe('rgb(28, 25, 23)');
    expect(await picture()).toEqual(['', '']);
  });

  test('holding an arrow keeps the view turning until it is let go; undo and redo arrows are turned a quarter', async ({ page }) => {
    await openLab(page);
    const drawer = page.getByRole('group', { name: 'panels' }).getByRole('button', { name: 'controls', exact: true });
    if ((await drawer.isVisible()) && (await drawer.getAttribute('aria-expanded')) === 'false') await drawer.click();
    const box = page.getByRole('region', { name: 'controls' });
    await expect(box).toBeVisible();
    // The undo arrow is turned a quarter clockwise and the redo arrow a quarter the other way (Christian, 2026-11-28).
    const turned = (name: string) =>
      box.getByRole('button', { name, exact: true }).locator('span').evaluate((el) => getComputedStyle(el).rotate);
    expect(await turned('undo')).toBe('90deg');
    expect(await turned('redo')).toBe('-90deg');

    // The window as it is, never scrolled: scrolling would slide the arrow out from under the pointer and end the hold.
    // Only the 3D view is looked at: a whole-window look also catches the arrow itself repainting its hover or focus
    // look after the pointer lifts, which Firefox does late (a 32 x 36 px patch around the turn-right arrow in the
    // failing release run), and that is not the model moving. On a wide window the controls box floats over the lower
    // right of the 3D view, arrow included, so the look stops at the box's edge (viewClearOf).
    const canvas = page.getByRole('img', { name: /^3D model:/ });
    const right = box.getByRole('button', { name: 'turn right', exact: true });
    await right.scrollIntoViewIfNeeded();
    const at = (await right.boundingBox())!;
    // Looked at where it sits in the window (an element screenshot would scroll it into view and end the hold).
    const looked = async () => viewClearOf((await canvas.boundingBox())!, (await box.boundingBox())!, page.viewportSize()!);
    const picture = async () => createHash('sha1').update(await page.screenshot({ clip: await looked() })).digest('hex');
    // The look has no arrow in it, and enough of the model that a turn shows.
    const view = (await canvas.boundingBox())!;
    const [modelX, modelY, modelWidth, modelHeight] = (await canvas.getAttribute('data-model-extent'))!.split(' ').map(Number);
    const model = { x: view.x + modelX, y: view.y + modelY, width: modelWidth, height: modelHeight };
    expect(overlap(await looked(), at)).toBe(0);
    expect(overlap(await looked(), model)).toBeGreaterThan((modelWidth * modelHeight) / 4);
    // A failed check below also says what the page heard since the press (pointer-trace.ts). Nothing is checked by it.
    const heard = () =>
      pointerTrace(page, `Held "turn right" at ${Math.round(at.x + at.width / 2)},${Math.round(at.y + at.height / 2)}.`);
    const changesFrom = (look: string) => expect.poll(picture).not.toBe(look).then(() => true, () => false);
    const still = await picture();
    await startPointerTrace(page, { selector: 'canvas[data-camera-polar]', attributes: ['data-camera-polar', 'data-model-extent'] });
    await page.mouse.move(at.x + at.width / 2, at.y + at.height / 2);
    await page.mouse.down();
    // Held: the view has moved, and it is still moving between two looks with no new press.
    const moved = await changesFrom(still);
    expect(moved, moved ? '' : `The view never moved. ${await heard()}`).toBe(true);
    const first = await picture();
    const moving = await changesFrom(first);
    expect(moving, moving ? '' : `The view moved once and then stood still. ${await heard()}`).toBe(true);
    await page.mouse.up();
    // Let go: the last step finishes drawing, and then the view stays where it is. A look taken the instant the
    // pointer lifts can catch that last step half drawn (Safari), so wait for two looks in a row to match first.
    let last = await picture();
    await expect
      .poll(async () => {
        await page.waitForTimeout(300);
        const now = await picture();
        const same = now === last;
        last = now;
        return same;
      })
      .toBe(true);
    const rested = last;
    await page.waitForTimeout(600);
    const after = await picture();
    expect(after, after === rested ? '' : `The view changed after it had come to rest. ${await heard()}`).toBe(rested);
  });

  test('the controls box: undo, up, redo / left, play, right / zoom out, down, zoom in, with a hide button', async ({ page }) => {
    await openLab(page);
    const drawer = page.getByRole('group', { name: 'panels' }).getByRole('button', { name: 'controls', exact: true });
    if ((await drawer.isVisible()) && (await drawer.getAttribute('aria-expanded')) === 'false') await drawer.click();
    const box = page.getByRole('region', { name: 'controls' });
    await expect(box).toBeVisible();
    await expect(page.getByTestId('anatomy-lab')).not.toContainText('orientation');
    const names = ['undo', 'tilt up', 'redo', 'turn left', 'turn the model by itself', 'turn right', 'zoom out', 'tilt down', 'zoom in'];
    const spots: { x: number; y: number }[] = [];
    for (const name of names) {
      const button = box.getByRole('button', { name, exact: true });
      const at = (await button.boundingBox())!;
      expect(at.width, name).toBeGreaterThanOrEqual(44);
      expect(at.height, name).toBeGreaterThanOrEqual(44);
      spots.push({ x: at.x + at.width / 2, y: at.y + at.height / 2 });
    }
    // Three rows of three: each row shares a line, each column a centre.
    for (let row = 0; row < 3; row += 1) {
      for (let col = 0; col < 3; col += 1) {
        expect(Math.abs(spots[row * 3 + col]!.y - spots[row * 3]!.y)).toBeLessThan(2);
        expect(Math.abs(spots[row * 3 + col]!.x - spots[col]!.x)).toBeLessThan(2);
      }
    }
    await expect(box.getByRole('button', { name: 'labels', exact: true })).toBeVisible();
    await expect(box.getByRole('button', { name: 'reset view' })).toHaveCount(0);
    // The box closes and opens again: with the remote icon (desktop's top row, or the bottom row on a phone).
    await drawer.click();
    await expect(box.getByRole('button', { name: 'tilt up' })).toBeHidden();
    await drawer.click();
    await expect(box.getByRole('button', { name: 'tilt up' })).toBeVisible();
  });

  test('each group heading folds with its arrow, and the − button hides the whole box', async ({ page }, testInfo) => {
    test.skip(sizeOf(testInfo) === 'desktop', 'on desktop the bone icon in the top row opens and closes the box instead of a − button');
    await openLab(page);
    const systems = page.getByRole('group', { name: 'panels' }).getByRole('button', { name: 'body systems', exact: true });
    if ((await systems.isVisible()) && (await systems.getAttribute('aria-expanded')) === 'false') await systems.click();
    await expandBodySystem(page);
    const list = page.getByRole('region', { name: 'structures' });
    const heading = list.getByRole('heading', { level: 4 }).first().getByRole('button');
    await expect(heading).toHaveAttribute('aria-expanded', 'true');
    const rows = await list.locator('li').count();
    expect(rows).toBeGreaterThan(0);
    await heading.click();
    await expect(heading).toHaveAttribute('aria-expanded', 'false');
    expect(await list.locator('li:visible').count()).toBeLessThan(rows);
    await heading.click();
    await expect(list.locator('li:visible')).toHaveCount(rows);
    // A structure's dot hides and shows it; the dot is a 44 px target named for what it does.
    const dot = list.getByRole('button', { name: /^hide /u }).first();
    const size = (await dot.boundingBox())!;
    expect(size.width).toBeGreaterThanOrEqual(44);
    expect(size.height).toBeGreaterThanOrEqual(44);

    const min = page.getByRole('button', { name: 'hide the body systems box' });
    await min.click();
    await expect(list).toBeHidden();
    await page.getByRole('button', { name: 'show the body systems box' }).click();
    await expect(list).toBeVisible();
  });

  test('the body systems box scrolls with the mouse wheel, and on desktop the top row of round icons opens and closes the boxes', async ({ page }, testInfo) => {
    test.skip(sizeOf(testInfo) !== 'desktop', 'the boxes sit beside the model only at the desktop width');
    // Loads a real body system, then does a dozen steps: more than the 30 s default on a busy machine.
    test.setTimeout(120_000);
    await markPanelsSeen(page);
    await page.goto('/preview/anatomy-lab');
    const body = page.getByTestId('anatomy-tree-body');
    await expect(body).toBeVisible({ timeout: 30_000 });
    await expandBodySystem(page);
    await expect(body.locator('li').first()).toBeVisible({ timeout: 30_000 });
    expect(await body.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true);
    const at = (await body.boundingBox())!;
    await page.mouse.move(at.x + at.width / 2, at.y + at.height / 2);
    await page.mouse.wheel(0, 400);
    await expect.poll(() => body.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);

    // No "−" fold buttons on desktop: the boxes are opened and closed from the top row.
    await expect(page.getByTestId('anatomy-tree-min')).toBeHidden();
    await expect(page.getByTestId('anatomy-remote-min')).toBeHidden();
    const dock = page.getByRole('group', { name: 'panels' });
    const stage = (await page.getByTestId('anatomy-stage').boundingBox())!;
    const bone = dock.getByRole('button', { name: 'body systems', exact: true });
    const learn = dock.getByRole('button', { name: 'learn', exact: true });
    const remote = dock.getByRole('button', { name: 'controls', exact: true });
    const [b, l, r] = await Promise.all([bone, learn, remote].map(async (button) => (await button.boundingBox())!));
    for (const box of [b, l, r]) {
      expect(box.width).toBeGreaterThanOrEqual(44);
      expect(box.height).toBeGreaterThanOrEqual(44);
    }
    // Bone at the stage's left edge, learn in the middle, remote at the right edge, all in one row.
    expect(b.x - stage.x).toBeLessThan(stage.width / 10);
    expect(Math.abs(l.x + l.width / 2 - (stage.x + stage.width / 2))).toBeLessThan(2);
    expect(stage.x + stage.width - (r.x + r.width)).toBeLessThan(stage.width / 10);
    expect(Math.abs(b.y - l.y)).toBeLessThan(1);
    expect(Math.abs(r.y - l.y)).toBeLessThan(1);
    // The icons never sit on the open boxes.
    const panelTops = await Promise.all([page.getByTestId('anatomy-rail').locator('section').first(), page.getByTestId('anatomy-inspector')].map(async (el) => (await el.boundingBox())?.y ?? Infinity));
    for (const top of panelTops) expect(top).toBeGreaterThanOrEqual(b.y + b.height);

    await expect(remote).toHaveAttribute('aria-expanded', 'false');
    await remote.click();
    for (const [button, panel] of [[bone, page.getByTestId('anatomy-tree-body')], [remote, page.getByTestId('anatomy-remote')]] as const) {
      await expect(button).toHaveAttribute('aria-expanded', 'true');
      await button.click();
      await expect(button).toHaveAttribute('aria-expanded', 'false');
      await expect(panel).toBeHidden();
      await button.click();
      await expect(button).toHaveAttribute('aria-expanded', 'true');
      await expect(panel).toBeVisible();
    }
  });

  test('desktop: the selected structure\'s seven round icon buttons (no bookmark while signed out) sit in one row', async ({ page }, testInfo) => {
    test.skip(sizeOf(testInfo) !== 'desktop', 'one row is for the desktop width');
    await markPanelsSeen(page);
    await page.goto('/preview/anatomy-lab?fixture');
    await openLabPanels(page);
    await expect(page.getByRole('button', { name: 'fixture cube A', exact: true })).toBeEnabled({ timeout: 20_000 });
    await page.getByRole('region', { name: 'structures' }).getByRole('button', { name: 'fixture cube A', exact: true }).click();
    const row = page.getByRole('group', { name: 'actions for the selected structure' });
    const boxes = await row.locator('button, a').evaluateAll((els) => els.map((el) => { const r = el.getBoundingClientRect(); return { y: Math.round(r.y), w: r.width, h: r.height, right: r.right }; }));
    expect(boxes).toHaveLength(7);
    expect(new Set(boxes.map((box) => box.y)).size).toBe(1);
    for (const box of boxes) { expect(box.w).toBeGreaterThanOrEqual(44); expect(box.h).toBeGreaterThanOrEqual(44); }
    const card = (await page.getByRole('region', { name: 'fixture cube A' }).boundingBox())!;
    expect(boxes[6].right).toBeLessThanOrEqual(card.x + card.width);
  });

  test('modifier shortcuts: zoom, move and turn by key and by wheel, and settings lists them', async ({ page }, testInfo) => {
    test.skip(sizeOf(testInfo) !== 'desktop', 'keyboard and wheel shortcuts need a keyboard and a mouse');
    await openLab(page);
    await openControls(page);
    await page.getByRole('button', { name: 'labels', exact: true }).click();
    const overlay = page.getByTestId('anatomy-labels');
    await expect(overlay.locator(':scope > span').first()).toBeVisible();
    // Where each label sits, and how spread out they are (a zoom spreads them).
    const read = () => overlay.evaluateAll((overlays) => overlays.flatMap((frameEl) => {
      const frame = frameEl.getBoundingClientRect();
      return [...frameEl.querySelectorAll(':scope > span')].map((span) => {
        const box = span.getBoundingClientRect();
        return { name: span.textContent ?? '', x: Math.round(box.x - frame.x), y: Math.round(box.y - frame.y) };
      });
    }));
    const key = (labels: Awaited<ReturnType<typeof read>>) => labels.map((l) => `${l.name}@${l.x},${l.y}`).sort().join('|');
    const meanX = (labels: Awaited<ReturnType<typeof read>>) => labels.reduce((sum, l) => sum + l.x, 0) / labels.length;
    const canvas = page.locator('canvas').first();
    await canvas.focus();
    const start = await read();

    // Shift + left arrow moves the model left; Shift + right arrow moves it back.
    await page.keyboard.press('Shift+ArrowLeft');
    await expect.poll(async () => meanX(await read())).toBeLessThan(meanX(start));
    await page.keyboard.press('Shift+ArrowRight');
    await expect.poll(async () => key(await read())).toEqual(key(start));

    // Alt + arrows turn and tip the body, and the opposite arrow undoes each.
    for (const [there, back] of [['Alt+ArrowLeft', 'Alt+ArrowRight'], ['Alt+ArrowUp', 'Alt+ArrowDown']] as const) {
      await page.keyboard.press(there);
      await expect.poll(async () => key(await read())).not.toEqual(key(start));
      await page.keyboard.press(back);
      await expect.poll(async () => key(await read())).toEqual(key(start));
    }

    // The main key with the up arrow zooms (the view changes) and with the down arrow zooms back out. The lab uses
    // Command where the browser reports an Apple platform (Safari's engine does, on any machine) and Ctrl elsewhere,
    // by the same rule as isApplePlatform in anatomyshortcuts.ts.
    const apple = await page.evaluate(() => /mac|iphone|ipad|ipod/i.test(navigator.platform) || /\bMac OS X\b|iPhone|iPad/i.test(navigator.userAgent));
    const mainKey = apple ? 'Meta' : 'Control';
    await page.keyboard.press(`${mainKey}+ArrowUp`);
    await expect.poll(async () => key(await read())).not.toEqual(key(start));
    await page.keyboard.press(`${mainKey}+ArrowDown`);
    await expect.poll(async () => key(await read())).toEqual(key(start));

    // The wheel with Shift held moves the model: backward left, forward right.
    const box = (await canvas.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.keyboard.down('Shift');
    await page.mouse.wheel(0, 100);
    await expect.poll(async () => meanX(await read())).toBeLessThan(meanX(start));
    await page.mouse.wheel(0, -100);
    await expect.poll(async () => key(await read())).toEqual(key(start));
    await page.keyboard.up('Shift');

    // The wheel with Alt held turns the body, and the other way turns it back.
    await page.keyboard.down('Alt');
    await page.mouse.wheel(0, 100);
    await expect.poll(async () => key(await read())).not.toEqual(key(start));
    await page.mouse.wheel(0, -100);
    await expect.poll(async () => key(await read())).toEqual(key(start));
    await page.keyboard.up('Alt');

    await page.getByRole('button', { name: 'settings', exact: true }).click();
    const keys = page.getByRole('region', { name: 'keys for the 3D view' });
    await expect(keys).toContainText('Shift + ← →');
    await expect(keys).toContainText('turn clockwise / counter-clockwise');
    await expect(keys).toContainText('tip head / feet toward you');
  });

  test('opening on page load leaves focus alone: the first Tab lands on the skip link, not the 3D view', async ({ page }) => {
    await openLab(page);
    await expect(page.getByTestId('anatomy-stage')).toHaveAttribute('data-ready', 'true', { timeout: 20_000 });
    expect(await page.evaluate(() => document.activeElement instanceof HTMLCanvasElement)).toBe(false);
    await expect(page.locator('canvas')).not.toBeFocused();
    await page.keyboard.press('Tab');
    await expect(page.getByRole('link', { name: 'skip to content' })).toBeFocused();
  });
});
