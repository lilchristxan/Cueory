import { expect, test } from '@playwright/test';
import { markPanelsSeen } from './clock';

// The home page's anatomy lab section (Christian's approved rendering, 2026-11-28). It is built wherever the lab's
// drafts are (staging, previews, and the drafts build these browser tests run on); the live build leaves it out.
test.describe('home: the anatomy lab teaser', () => {
  // The launch-updates pop-up opens ten seconds after load and takes focus into itself. Safari loads the 37 pictures
  // slowly enough that these tests were still typing on the slider when it opened, and the keys went to the pop-up.
  test.beforeEach(async ({ page }) => {
    await markPanelsSeen(page);
  });

  test('the slider moves by itself until someone uses it, then it is theirs', async ({ page }) => {
    await page.goto('/');
    const section = page.locator('[data-labtease]');
    await expect(section).toHaveCount(1);
    await section.scrollIntoViewIfNeeded();
    const slider = section.getByRole('slider', { name: 'spread structures apart' });
    const frame = section.locator('.labtease-frame:visible');
    await expect(section.getByRole('heading', { name: 'the anatomy lab' })).toBeVisible();

    // By itself: the slider leaves 0 and the picture changes with it.
    await expect.poll(async () => Number(await slider.inputValue())).toBeGreaterThan(2);
    await expect.poll(async () => (await frame.getAttribute('src')) ?? '').not.toMatch(/\/00\.webp$/);

    // Used: it goes where it is put and stays there.
    await slider.focus();
    await page.keyboard.press('Home');
    await expect(section).toHaveAttribute('data-labtease', 'yours');
    await expect(slider).toHaveValue('0');
    await page.keyboard.press('ArrowRight');
    await expect(slider).toHaveValue('1');
    await page.waitForTimeout(600);
    await expect(slider).toHaveValue('1');
    await expect(slider).toHaveAttribute('aria-valuetext', '3%');

    // One picture at a time, filling the stage exactly, and the slider's step is the picture's file.
    await expect(frame).toHaveCount(1);
    await expect(frame).toHaveAttribute('src', /\/images\/home\/anatomy-spread\/(wide|tall)-\d+\/01\.webp$/);
    const stage = await section.locator('.labtease-stage').boundingBox();
    const whole = await frame.boundingBox();
    expect(whole!.width).toBeCloseTo(stage!.width, 0);
    expect(whole!.height).toBeCloseTo(stage!.height, 0);

    await page.keyboard.press('End');
    await expect(slider).toHaveValue('36');
    await expect(frame).toHaveAttribute('src', /\/36\.webp$/);
    await expect.poll(() => frame.evaluate((img) => (img as HTMLImageElement).complete && (img as HTMLImageElement).naturalWidth > 0)).toBe(true);

    // Nothing here makes the page scroll sideways, and the way in is a full-size target.
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
    const open = await section.getByTestId('labtease-open').boundingBox();
    expect(open!.height).toBeGreaterThanOrEqual(44);
    await expect(section.getByTestId('labtease-open')).toHaveAttribute('href', '/preview/anatomy-lab');
  });

  test('with reduced motion nothing moves by itself, and the slider still works', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/');
    const section = page.locator('[data-labtease]');
    await expect(section).toHaveCount(1);
    await section.scrollIntoViewIfNeeded();
    const slider = section.getByRole('slider', { name: 'spread structures apart' });
    await page.waitForTimeout(700);
    await expect(slider).toHaveValue('0');
    await slider.focus();
    await page.keyboard.press('End');
    await expect(slider).toHaveValue('36');
  });

  test('the first picture is plain markup with its size, and no picture of the other orientation is fetched', async ({ page }) => {
    const fetched: string[] = [];
    page.on('request', (request) => {
      if (request.url().includes('/images/home/anatomy-spread/')) fetched.push(new URL(request.url()).pathname);
    });
    await page.goto('/');
    const section = page.locator('[data-labtease]');
    await expect(section).toHaveCount(1);
    // One <picture>: the tall first picture is the <img>, the wide one a <source> for wide screens, so the browser
    // fetches only the one on show.
    const first = section.locator('picture img[data-labtease-frame]');
    await expect(first).toHaveAttribute('width', /^\d+$/);
    await expect(first).toHaveAttribute('height', /^\d+$/);
    await expect(first).toHaveAttribute('loading', 'lazy');
    await expect(first).toHaveAttribute('decoding', 'async');
    await expect(first).toHaveAttribute('src', /\/images\/home\/anatomy-spread\/tall-\d+\/00\.webp$/);
    const wideSource = section.locator('picture source');
    await expect(wideSource).toHaveAttribute('srcset', /\/images\/home\/anatomy-spread\/wide-\d+\/00\.webp$/);
    await expect(wideSource).toHaveAttribute('width', /^\d+$/);
    await expect(wideSource).toHaveAttribute('height', /^\d+$/);
    await section.scrollIntoViewIfNeeded();
    const shownKind = (await page.evaluate(() => window.matchMedia('(orientation: landscape), (min-width: 40em)').matches)) ? 'wide' : 'tall';
    const otherKind = shownKind === 'wide' ? 'tall' : 'wide';
    await expect.poll(() => fetched.filter((path) => path.includes(`/${shownKind}-`)).length).toBeGreaterThan(5);
    expect(fetched.filter((path) => path.includes(`/${otherKind}-`))).toEqual([]);
    // On an ordinary (1x) screen the big 4K and 2160 sets are never fetched; a sharp screen (Desktop Safari's 2x at
    // 1440 px) is what they are for, so there they are expected (chooseSet in labtease.ts).
    if ((await page.evaluate(() => window.devicePixelRatio)) === 1) {
      expect(fetched.filter((path) => path.includes('wide-3840') || path.includes('tall-2160'))).toEqual([]);
    }

    // The script never edits the page's <picture>: its <source> and the <img> fallback stay as written (changing them
    // made Safari fetch the other orientation and stopped Firefox on step 1). Its own pictures take over instead.
    await expect(wideSource).toHaveCount(1);
    await expect(first).toHaveAttribute('src', /\/images\/home\/anatomy-spread\/tall-\d+\/00\.webp$/);
    await expect(first).toHaveAttribute('loading', 'lazy');
    await expect.poll(() => section.locator('.labtease-frame:visible').count()).toBe(1);
    await expect(section.locator('picture img')).toBeHidden();
  });

  test('the sweep never shows a picture that has not arrived', async ({ page }) => {
    // Hold every picture after the first few back, so the sweep has to wait for them.
    await page.route('**/images/home/anatomy-spread/**', async (route) => {
      const step = Number(new URL(route.request().url()).pathname.match(/(\d+)\.webp$/)?.[1] ?? 0);
      if (step > 3) await new Promise((resolve) => setTimeout(resolve, 4000));
      await route.continue();
    });
    await page.goto('/');
    const section = page.locator('[data-labtease]');
    await section.scrollIntoViewIfNeeded();
    const slider = section.getByRole('slider', { name: 'spread structures apart' });
    await expect.poll(async () => Number(await slider.inputValue())).toBeGreaterThanOrEqual(3);
    const high = await slider.evaluate(async (input) => {
      let max = 0;
      const end = Date.now() + 700;
      while (Date.now() < end) {
        max = Math.max(max, Number((input as HTMLInputElement).value));
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
      return max;
    });
    expect(high).toBeLessThanOrEqual(4);
  });
});
