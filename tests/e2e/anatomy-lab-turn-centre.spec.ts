import { expect, test, type Locator, type Page } from '@playwright/test';
import { markPanelsSeen } from './clock';
import { pointerTrace, startPointerTrace } from './pointer-trace';

/**
 * The controls turn the body about its own centre (Christian, 2026-12-05): the arrows never swing the model off the
 * stage, tilting stops short of the poles instead of flipping, and the controls are never selectable text. Against the
 * test fixture; the canvas publishes the camera's polar angle and the model's box on screen as data attributes.
 */

async function openLab(page: Page) {
  await markPanelsSeen(page);
  await page.goto('/preview/anatomy-lab?fixture');
  // The lab now opens on page load; wait for its stage instead of the removed cover button.
  await expect(page.getByTestId('anatomy-stage')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole('slider', { name: /Spread structures apart/ })).toBeEnabled({ timeout: 20_000 });
  const drawer = page.getByRole('group', { name: 'Panels' }).getByRole('button', { name: 'Controls', exact: true });
  if ((await drawer.isVisible()) && (await drawer.getAttribute('aria-expanded')) === 'false') await drawer.click();
  await expect(page.getByRole('region', { name: 'Controls' })).toBeVisible();
  const canvas = page.getByRole('img', { name: /^3D model:/ });
  await expect(canvas).toHaveAttribute('data-model-extent', /.+/, { timeout: 20_000 });
  return canvas;
}

const read = (canvas: Locator) =>
  canvas.evaluate((el) => {
    const [x, y, width, height] = (el.getAttribute('data-model-extent') ?? '0 0 0 0').split(' ').map(Number);
    return { polar: Number(el.getAttribute('data-camera-polar')), x, y, width, height, w: el.clientWidth, h: el.clientHeight };
  });

/** The model stays whole and near the middle of the 3D view. */
async function expectCentred(canvas: Locator) {
  const v = await read(canvas);
  expect(v.x).toBeGreaterThanOrEqual(-1);
  expect(v.y).toBeGreaterThanOrEqual(-1);
  expect(v.x + v.width).toBeLessThanOrEqual(v.w + 1);
  expect(v.y + v.height).toBeLessThanOrEqual(v.h + 1);
  expect(Math.abs(v.x + v.width / 2 - v.w / 2)).toBeLessThan(v.w * 0.2);
  expect(Math.abs(v.y + v.height / 2 - v.h / 2)).toBeLessThan(v.h * 0.2);
}

test.describe('anatomy lab: turning about the centre', () => {
  test('turning left and tilting keep the whole model centred in view', async ({ page }) => {
    const canvas = await openLab(page);
    const box = page.getByRole('region', { name: 'Controls' });
    await expectCentred(canvas);
    for (let i = 0; i < 6; i += 1) {
      await box.getByRole('button', { name: 'Turn left', exact: true }).click();
      await page.waitForTimeout(80);
      await expectCentred(canvas);
    }
    for (let i = 0; i < 3; i += 1) {
      await box.getByRole('button', { name: 'Tilt up', exact: true }).click();
      await page.waitForTimeout(80);
      await expectCentred(canvas);
    }
  });

  test('holding tilt up then down stops short of the poles, stays centred and stops on release', async ({ page }) => {
    const canvas = await openLab(page);
    const box = page.getByRole('region', { name: 'Controls' });
    // A failed check below says what the page heard during that hold (pointer-trace.ts). Nothing is checked by it.
    let heard = '';
    const hold = async (name: string) => {
      const button = box.getByRole('button', { name, exact: true });
      await button.scrollIntoViewIfNeeded();
      const at = (await button.boundingBox())!;
      await startPointerTrace(page, { selector: 'canvas[data-camera-polar]', attributes: ['data-camera-polar'] });
      await page.mouse.move(at.x + at.width / 2, at.y + at.height / 2);
      await page.mouse.down();
      await page.waitForTimeout(2000);
      const during = await read(canvas);
      heard = await pointerTrace(page, `Held "${name}" at ${Math.round(at.x + at.width / 2)},${Math.round(at.y + at.height / 2)} for 2000 ms.`);
      await page.mouse.up();
      return during;
    };
    const during = await hold('Tilt up');
    // Each button runs to one end of the range and stops there: never past the margin from straight above or below.
    expect(during.polar, heard).toBeGreaterThanOrEqual(29);
    expect(during.polar, heard).toBeLessThanOrEqual(151);
    expect(Math.abs(during.polar - 90), heard).toBeGreaterThan(50);
    await expectCentred(canvas);
    const still = await read(canvas);
    await page.waitForTimeout(500);
    expect(await read(canvas)).toEqual(still);

    const down = await hold('Tilt down');
    expect(down.polar, heard).toBeGreaterThanOrEqual(29);
    expect(down.polar, heard).toBeLessThanOrEqual(151);
    expect(Math.abs(down.polar - during.polar), heard).toBeGreaterThan(40); // it turned back, and did not jump past the end
    await expectCentred(canvas);
    const rest = await read(canvas);
    await page.waitForTimeout(500);
    expect(await read(canvas)).toEqual(rest);
  });

  test('keyboard activation still turns the model after a repeated pointer hold', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const canvas = await openLab(page);
    const box = page.getByRole('region', { name: 'Controls' });
    const up = box.getByRole('button', { name: 'Tilt up', exact: true });
    const down = box.getByRole('button', { name: 'Tilt down', exact: true });
    const start = await read(canvas);
    await up.scrollIntoViewIfNeeded();
    const at = (await up.boundingBox())!;
    await page.mouse.move(at.x + at.width / 2, at.y + at.height / 2);
    await page.mouse.down();
    try {
      // Observed movement must exceed a single 7.5-degree click before release.
      await expect.poll(async () => Math.abs((await read(canvas)).polar - start.polar), { timeout: 15_000 }).toBeGreaterThan(10);
    } finally {
      await page.mouse.up();
    }
    // Reset through a different control, not a rotation pointer press (which would clear held()).
    await box.getByRole('button', { name: 'anterior view', exact: true }).click();
    await expect.poll(async () => (await read(canvas)).polar).toBe(start.polar);
    await up.press('Enter');
    await expect.poll(async () => Math.abs((await read(canvas)).polar - start.polar)).toBe(7.5);
    await expectCentred(canvas);
    await down.press('Space');
    await expect.poll(async () => (await read(canvas)).polar).toBe(start.polar);
    await expectCentred(canvas);
  });

  test('the controls are not selectable text', async ({ page }) => {
    await openLab(page);
    const box = page.getByRole('region', { name: 'Controls' });
    for (const name of ['Turn left', 'Turn right', 'Tilt up', 'Tilt down', 'Zoom in', 'Zoom out']) {
      const button = box.getByRole('button', { name, exact: true });
      const styles = await button.evaluate((el) => {
        const inner = el.querySelector('span, svg') ?? el;
        return [el, inner].map((node) => {
          const c = getComputedStyle(node);
          return [c.userSelect, c.getPropertyValue('-webkit-user-select') || c.userSelect];
        });
      });
      for (const [standard] of styles) expect(standard).toBe('none');
      await expect(button).toBeVisible();
    }
  });
});
