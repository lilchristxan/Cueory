import { expect, test } from '@playwright/test';
import * as siteSettings from '../../src/config/site';

test.describe('living sky preview (w17)', () => {
  test.use({ reducedMotion: 'reduce' });

  test('scrubs the paused reference clock with the keyboard and selects preview presets', async ({ page }) => {
    await page.goto('/preview/sky');
    const controls = page.getByRole('region', { name: 'The living sky, over one full day' });
    const slider = controls.getByRole('slider', { name: 'Time of day' });
    await expect(slider).toHaveValue('7.4');
    await expect(slider).toHaveAttribute('aria-valuetext', '7:24 AM');
    await expect(controls.getByRole('button', { name: 'Play', exact: true })).toBeDisabled();
    await slider.focus();
    await slider.press('Home');
    await expect(slider).toHaveAttribute('aria-valuetext', '12:00 AM');
    await controls.getByLabel('Weather', { exact: true }).selectOption('snow');
    await expect(controls.getByLabel('Weather', { exact: true })).toHaveValue('snow');
    await expect(controls.getByText(/· snow · sun/)).toBeVisible();
    await controls.getByLabel('Speed', { exact: true }).selectOption('600');
    await expect(controls.getByLabel('Speed', { exact: true })).toHaveValue('600');
    await controls.getByLabel('Theme', { exact: true }).selectOption('light');
    await expect(controls.getByLabel('Theme', { exact: true })).toHaveValue('light');
    await expect(controls.locator('.sky-preview-clock')).toContainText(/12:00 AM · sky at \d+:\d{2} PM/);
    await expect(slider).toHaveAttribute('aria-valuetext', '12:00 AM');
    await expect(page.locator('#sky-preview-backdrop canvas')).toHaveCount(0);
    await controls.getByRole('button', { name: 'Phone view', exact: true }).click();
    const stage = page.locator('#sky-preview-stage');
    await expect(stage).toHaveAttribute('data-phone', 'true');
    const bounds = await stage.boundingBox();
    expect(bounds).not.toBeNull();
    expect(bounds!.width).toBeLessThanOrEqual(390.5);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
    await controls.getByRole('button', { name: 'Desktop view', exact: true }).click();
    await expect(stage).toHaveAttribute('data-phone', 'false');
  });

  test('keeps the clock still without WebGL while allowing manual scrubbing', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.addInitScript(() => {
      const original = HTMLCanvasElement.prototype.getContext;
      Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', {
        configurable: true,
        value: function (this: HTMLCanvasElement, type: string, ...options: unknown[]) {
          if (type === 'webgl' || type === 'webgl2' || type === 'experimental-webgl') return null;
          return Reflect.apply(original, this, [type, ...options]);
        },
      });
    });
    await page.goto('/preview/sky');
    const controls = page.getByRole('region', { name: 'The living sky, over one full day' });
    const slider = controls.getByRole('slider', { name: 'Time of day' });
    await expect(controls.getByRole('button', { name: 'Play', exact: true })).toBeDisabled();
    await controls.getByLabel('Weather', { exact: true }).selectOption('snow');
    await expect(controls.getByText(/· snow · sun/)).toBeVisible();
    // Wait through several potential animation frames after hydration.
    await page.evaluate(() => new Promise<void>(resolve => {
      const start = performance.now();
      function tick(now: number) {
        if (now - start >= 250) resolve();
        else requestAnimationFrame(tick);
      }
      requestAnimationFrame(tick);
    }));
    await expect(slider).toHaveValue('7.4');
    await expect(page.locator('#sky-preview-backdrop canvas')).toHaveCount(0);
    await slider.press('End');
    await expect(slider).toHaveValue('24');
    await expect(slider).toHaveAttribute('aria-valuetext', '12:00 AM');
  });

  test('never requests location on load, and obeys the shared default-off location gate', async ({ page }) => {
    await page.addInitScript(() => {
      const observed = window as Window & { previewLocationCalls?: number };
      observed.previewLocationCalls = 0;
      Object.defineProperty(navigator, 'geolocation', {
        configurable: true,
        value: {
          getCurrentPosition: (_success: unknown, failure: (error: { code: number }) => void) => {
            observed.previewLocationCalls = (observed.previewLocationCalls ?? 0) + 1;
            failure({ code: 1 });
          },
        },
      });
    });
    await page.goto('/preview/sky');
    const locationButton = page.getByRole('button', { name: 'Turn on location', exact: true });
    const enabled = Reflect.get(siteSettings, 'skyLocationEnabled') === true;
    await expect(locationButton).toHaveCount(enabled ? 1 : 0);
    const calls = () => page.evaluate(() => (window as Window & { previewLocationCalls?: number }).previewLocationCalls);
    expect(await calls()).toBe(0);
    if (enabled) {
      await locationButton.click();
      await expect(page.getByText('Location declined. Using Tempe.')).toBeVisible();
      expect(await calls()).toBe(1);
    }
    // No automatic re-prompt when a time/theme control is used.
    await page.getByRole('slider', { name: 'Time of day' }).press('End');
    expect(await calls()).toBe(enabled ? 1 : 0);
  });
});
