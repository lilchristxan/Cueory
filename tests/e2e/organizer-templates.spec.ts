import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

/** Template chooser and PNG export for the organizer (task organizer 2). */
async function chooser(page: Page, query = '') {
  await page.goto(`/organizer${query}`);
  await expect(page.getByRole('region', { name: 'Start from a template' })).toBeVisible();
}

test.describe('organizer templates', () => {
  test('a new organizer opens on "Start from a template", with Blank chosen and six cards', async ({ page }) => {
    await chooser(page);
    const screen = page.getByRole('region', { name: 'Start from a template' });
    await expect(screen.getByRole('button', { name: 'Blank' })).toHaveAttribute('aria-pressed', 'true');
    for (const name of ['Concept map', 'Flowchart', 'Cause-and-effect chain', 'Compare two things', 'Care plan boxes']) await expect(screen.getByRole('button', { name })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  });

  test('initial chooser keeps normal page Tab order and Escape opens the canvas', async ({ page }) => {
    await chooser(page);
    const screen = page.getByRole('region', { name: 'Start from a template' });
    expect(await page.locator('.dg-app').evaluate((el) => (el as HTMLElement).inert)).toBe(true);
    await expect(screen).not.toHaveAttribute('aria-modal', 'true');
    await page.keyboard.press('Tab');
    await expect(page.getByRole('link', { name: 'skip to content' })).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(screen.getByRole('link', { name: 'Back to lesson' })).toBeFocused();
    for (const name of ['Blank', 'Concept map', 'Flowchart', 'Cause-and-effect chain', 'Compare two things', 'Care plan boxes', 'Cancel', /Use template/]) {
      await page.keyboard.press('Tab');
      await expect(screen.getByRole('button', { name })).toBeFocused();
    }
    await page.keyboard.press('Tab');
    expect(await page.evaluate(() => !!document.activeElement?.closest('[data-site-footer]'))).toBe(true);
    await page.keyboard.press('Shift+Tab');
    await expect(screen.getByRole('button', { name: /Use template/ })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(screen).toHaveCount(0);
    await expect(page.getByRole('group', { name: /Diagram canvas/ })).toBeFocused();
    expect(await page.locator('.dg-app').evaluate((el) => (el as HTMLElement).inert)).toBe(false);
  });

  test('reopened chooser is modal, traps focus, and Escape restores the opener', async ({ page }) => {
    await page.goto('/organizer?example=making-tea');
    await expect(page.getByRole('group', { name: /Diagram canvas/ })).toBeVisible();
    const more = page.getByRole('button', { name: 'More' });
    let openerName: string;
    if (await more.isVisible()) {
      await more.click();
      openerName = 'Templates';
    } else {
      await page.getByRole('button', { name: 'Open format panel' }).click();
      openerName = 'Start from a template';
    }
    const opener = page.getByRole('button', { name: openerName });
    // Simulate activation on browsers where pointer clicks do not first focus the button.
    await page.getByRole('group', { name: /Diagram canvas/ }).focus();
    await expect(opener).not.toBeFocused();
    await opener.dispatchEvent('click');
    const dialog = page.getByRole('dialog', { name: 'Start from a template' });
    await expect(dialog).toBeVisible();
    const blank = dialog.getByRole('button', { name: 'Blank' });
    const back = dialog.getByRole('link', { name: 'Back to lesson' });
    const use = dialog.getByRole('button', { name: /Use template/ });

    await expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(await dialog.evaluate((el) => el.matches(':modal'))).toBe(true);
    await expect(blank).toBeFocused();
    // Native modality must also prevent focus escaping to the surrounding site, not just the editor.
    const focusStayedInDialog = await page.evaluate(() => {
      const skip = document.querySelector<HTMLElement>('a[href="#main"]');
      const footer = document.querySelector<HTMLElement>('[data-site-footer] a');
      if (!skip || !footer) throw new Error('Missing site navigation controls');
      const before = document.activeElement;
      skip.focus();
      const afterSkip = document.activeElement === before;
      footer.focus();
      return afterSkip && document.activeElement === before;
    });
    expect(focusStayedInDialog).toBe(true);
    await expect(blank).toBeFocused();
    expect(await page.locator('.dg-app').evaluate((el) => (el as HTMLElement).inert)).toBe(true);

    await use.focus();
    await page.keyboard.press('Tab');
    await expect(back).toBeFocused();
    await page.keyboard.press('Shift+Tab');
    await expect(use).toBeFocused();

    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(opener).toBeFocused();
    expect(await page.locator('.dg-app').evaluate((el) => (el as HTMLElement).inert)).toBe(false);
  });

  test('Cancel opens an empty canvas', async ({ page }) => {
    await chooser(page);
    await page.getByRole('button', { name: 'Cancel' }).click();
    await expect(page.getByRole('group', { name: 'Diagram canvas' })).toBeVisible();
    await expect(page.getByLabel('Diagram outline').getByRole('listitem')).toHaveCount(0);
  });

  test('using the Flowchart template draws its shapes and links, and Undo takes it back', async ({ page }) => {
    await chooser(page);
    await page.getByRole('button', { name: 'Flowchart' }).click();
    await expect(page.getByRole('button', { name: 'Flowchart' })).toHaveAttribute('aria-pressed', 'true');
    await page.getByRole('button', { name: /Use template/ }).click();
    await expect(page.getByRole('region', { name: 'Start from a template' })).toHaveCount(0);
    const dialog = page.getByRole('dialog', { name: 'Start from a template' });
    await expect(dialog).toHaveCount(0);
    const shapeCount = await page.locator('.dg-shape').count();
    const linkCount = await page.locator('.dg-link').count();
    expect(shapeCount).toBe(4);
    expect(linkCount).toBe(3);

    let openerName: string;
    const more = page.getByRole('button', { name: 'More' });
    if (await more.isVisible()) {
      await more.click();
      openerName = 'Templates';
      await page.getByRole('button', { name: openerName }).click();
    } else {
      await page.getByRole('button', { name: 'Open format panel' }).click();
      openerName = 'Start from a template';
      await page.getByRole('button', { name: openerName }).click();
    }
    await expect(dialog).toBeVisible();
    await page.keyboard.press('Control+z');
    await expect(dialog).toBeVisible();
    await expect(page.locator('.dg-shape')).toHaveCount(shapeCount);
    await expect(page.locator('.dg-link')).toHaveCount(linkCount);
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(page.getByRole('button', { name: openerName })).toBeFocused();
    await expect(page.locator('.dg-shape')).toHaveCount(shapeCount);
    await expect(page.locator('.dg-link')).toHaveCount(linkCount);

    if (openerName === 'Templates') await page.keyboard.press('Escape');
    else await page.getByRole('complementary', { name: 'Format panel' }).getByRole('button', { name: 'Close format panel' }).click();
    await page.getByRole('button', { name: 'Undo' }).click();
    await expect(page.locator('.dg-shape')).toHaveCount(0);
  });

  test('tablet and desktop toolbar actions do not overlap zoom controls', async ({ page }) => {
    for (const width of [820, 1024, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto('/organizer?example=making-tea');

      const more = page.getByRole('button', { name: 'Diagram file' });
      const signIn = page.getByRole('link', { name: 'Sign in to save' });
      const exportPng = page.getByRole('button', { name: 'Export PNG' });
      await expect(more).toBeVisible();
      await expect(signIn).toBeVisible();
      await expect(exportPng).toBeVisible();
      if (width <= 1180) {
        await expect(page.locator('.dg-action-compact').filter({ hasText: 'Sign in' })).toBeVisible();
        await expect(page.locator('.dg-action-compact').filter({ hasText: 'PNG' })).toBeVisible();
      } else {
        await expect(page.locator('.dg-action-full').filter({ hasText: 'Sign in to save' })).toBeVisible();
        await expect(page.locator('.dg-action-full').filter({ hasText: 'Export PNG' })).toBeVisible();
      }

      const boxes = await page.evaluate(() => {
        const bounds = (selector: string) => [...document.querySelectorAll<HTMLElement>(selector)].map((el) => {
          const r = el.getBoundingClientRect();
          return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height };
        });
        return {
          actions: bounds('.dg-bar-side[data-end] .dg-action'),
          zoom: bounds('.dg-bar-mid .dg-btn'),
          viewportWidth: document.documentElement.clientWidth,
        };
      });
      expect(boxes.actions).toHaveLength(3);
      expect(boxes.zoom).toHaveLength(6);
      for (const action of boxes.actions) {
        expect(action.width).toBeGreaterThan(0);
        expect(action.height).toBeGreaterThanOrEqual(44);
        expect(action.left).toBeGreaterThanOrEqual(0);
        expect(action.right).toBeLessThanOrEqual(boxes.viewportWidth);
        for (const control of boxes.zoom) {
          const overlap = action.left < control.right && control.left < action.right && action.top < control.bottom && control.top < action.bottom;
          expect(overlap).toBe(false);
        }
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    }
  });

  test('the chooser can be reopened from the editor and keeps the current diagram when cancelled', async ({ page }) => {
    await page.goto('/organizer?example=making-tea');
    await expect(page.getByRole('group', { name: 'Diagram canvas' })).toBeVisible();
    const more = page.getByRole('button', { name: 'More' });
    let openerName: string;
    if (await more.isVisible()) {
      await more.click();
      openerName = 'Templates';
      await page.getByRole('button', { name: openerName }).click();
    } else {
      await page.getByRole('button', { name: 'Open format panel' }).click();
      openerName = 'Start from a template';
      await page.getByRole('button', { name: openerName }).click();
    }
    await expect(page.getByRole('dialog', { name: 'Start from a template' })).toBeVisible();
    await expect(page.locator('.dg-app')).toHaveAttribute('inert', '');
    await page.getByRole('button', { name: 'Cancel' }).click();
    await expect(page.getByRole('group', { name: /Diagram canvas/ }).getByRole('button', { name: 'Rounded box: Boil the water' })).toBeAttached();
    await expect(page.getByRole('button', { name: openerName })).toBeFocused();
    await expect(page.locator('.dg-app')).not.toHaveAttribute('inert', '');
  });

  test('using a reopened template restores canvas focus when its opener is removed', async ({ page }) => {
    await page.goto('/organizer?example=making-tea');
    const canvas = page.getByRole('group', { name: /Diagram canvas/ });
    await expect(canvas).toBeVisible();
    const originalShapes = await page.locator('.dg-shape').count();
    const originalLinks = await page.locator('.dg-link').count();
    expect(originalShapes).toBeGreaterThan(0);
    const more = page.getByRole('button', { name: 'More' });
    if (await more.isVisible()) {
      await more.click();
      await page.getByRole('button', { name: 'Templates', exact: true }).click();
    } else {
      await page.getByRole('button', { name: 'Open format panel' }).click();
      await page.getByRole('button', { name: 'Start from a template' }).click();
    }
    const dialog = page.getByRole('dialog', { name: 'Start from a template' });
    await dialog.getByRole('button', { name: /Use template/ }).click();
    await expect(dialog).toHaveCount(0);
    await expect(canvas).toBeFocused();
    await expect(page.locator('.dg-shape')).toHaveCount(0);
    await page.getByRole('button', { name: 'Undo' }).click();
    await expect(page.locator('.dg-shape')).toHaveCount(originalShapes);
    await expect(page.locator('.dg-link')).toHaveCount(originalLinks);
  });

  test('keyboard: Tab reaches the next card and Enter chooses it', async ({ page }) => {
    await chooser(page);
    await page.getByRole('button', { name: 'Blank' }).focus();
    await page.keyboard.press('Tab');
    await page.keyboard.press('Enter');
    await expect(page.getByRole('button', { name: 'Concept map' })).toHaveAttribute('aria-pressed', 'true');
  });
});

test.describe('organizer PNG export', () => {
  test('downloads a real PNG named after the page, with no request to anywhere else', async ({ page }) => {
    await page.goto('/organizer?example=making-tea');
    await expect(page.getByRole('group', { name: 'Diagram canvas' })).toBeVisible();
    const external: string[] = [];
    page.on('request', (r) => { const u = r.url(); if (!u.startsWith('http://localhost') && !u.startsWith('data:') && !u.startsWith('blob:')) external.push(u); });
    const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Export PNG' }).click()]);
    expect(download.suggestedFilename()).toBe('organizer.png');
    const bytes = readFileSync((await download.path())!);
    expect([...bytes.subarray(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    expect(bytes.length).toBeGreaterThan(5000);
    expect(external).toEqual([]);
  });

  test('an empty canvas has nothing to export', async ({ page }) => {
    await page.goto('/organizer');
    await page.getByRole('button', { name: 'Cancel' }).click();
    await expect(page.getByRole('button', { name: 'Export PNG' })).toBeDisabled();
  });
});
