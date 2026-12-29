import { expect, test } from '@playwright/test';

/**
 * A page opened in a background tab has nothing on screen to time, so the living sky is timed when the tab is first
 * looked at. A slow device that hides its graphics chip ("Apple GPU", as WebKit reports on every machine) then keeps the
 * still sky.
 */
test('a slow device keeps the still sky when the page was opened in a background tab', async ({ page }) => {
  await page.addInitScript(() => {
    const seen = window as unknown as { skyTimed: number; look: () => void };
    seen.skyTimed = 0;
    let hidden = true;
    Object.defineProperty(document, 'hidden', { get: () => hidden });
    Object.defineProperty(document, 'visibilityState', { get: () => (hidden ? 'hidden' : 'visible') });
    seen.look = () => { hidden = false; document.dispatchEvent(new Event('visibilitychange')); };
    const real = HTMLCanvasElement.prototype.getContext as (this: HTMLCanvasElement, kind: string, options?: object) => unknown;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, kind: string, options?: object) {
      // The test machine draws in software, which the sky would refuse by name: let it through as WebKit does.
      const gl = real.call(this, kind, kind === 'webgl' ? { ...options, failIfMajorPerformanceCaveat: false } : options);
      if (kind !== 'webgl' || !gl) return gl;
      const context = gl as WebGLRenderingContext;
      const parameter = context.getParameter.bind(context);
      context.getParameter = (name: number) => (name === 0x9246 ? 'Apple GPU' : parameter(name));
      // Every frame takes at least 60 ms to finish, so a full-size one would take far more than the limit.
      context.readPixels = () => {
        seen.skyTimed += 1;
        const end = performance.now() + 60;
        while (performance.now() < end) { /* a slow chip */ }
      };
      return gl;
    } as typeof HTMLCanvasElement.prototype.getContext;
  });
  await page.goto('/courses');
  const sky = page.locator('[data-sky-background]');
  await expect(sky).toHaveAttribute('data-sky-active', '');
  test.skip(!(await page.evaluate(() => document.createElement('canvas').getContext('webgl') !== null)), 'this browser has no WebGL');
  const timed = () => page.evaluate(() => (window as unknown as { skyTimed: number }).skyTimed);
  expect(await timed()).toBe(0);
  await expect(sky.locator('canvas')).toHaveCount(1);
  await page.evaluate(() => (window as unknown as { look: () => void }).look());
  await expect(sky.locator('canvas')).toHaveCount(0);
  expect(await timed()).toBeGreaterThan(0);
});
