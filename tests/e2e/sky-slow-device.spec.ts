import { expect, test } from '@playwright/test';

/**
 * A browser that hides its graphics chip (WebKit answers "Apple GPU" on every machine) has to time a test frame before
 * the living sky starts. This checks it on the real page, where the canvas must have its full size to be timed: a
 * canvas measured at 0 by 0 skips the check, and a slow device then runs the full-screen shader.
 */
for (const path of ['/', '/courses']) {
  test(`${path}: a slow device that hides its graphics chip keeps the still sky`, async ({ page }) => {
    await page.addInitScript(() => {
      const seen = window as unknown as { skyTimed: number };
      seen.skyTimed = 0;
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
    await page.goto(path);
    const sky = page.locator('[data-sky-background]');
    await expect(sky).toHaveAttribute('data-sky-active', '');
    test.skip(!(await page.evaluate(() => document.createElement('canvas').getContext('webgl') !== null)), 'this browser has no WebGL');
    await expect(sky.locator('canvas')).toHaveCount(0);
    expect(await page.evaluate(() => (window as unknown as { skyTimed: number }).skyTimed)).toBe(3);
  });
}
