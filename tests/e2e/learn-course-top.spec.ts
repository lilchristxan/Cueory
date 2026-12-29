import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

/**
 * The top of /learn follows Christian's approved phone rendering (2026-11-30): centred title and counts, the borderless
 * study loop ring with its centre readout, and the coming-soon card. The round three-line menu button at the left, the
 * centred logo and the side panel that slides in and dims the page apply to every page with the header.
 * The playwright projects run these at phone, tablet and desktop sizes, in Light and Evening.
 */
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    try {
      localStorage.setItem('cueory-promo-seen', String(Date.now()));
      localStorage.setItem('cueory-signup-popup-seen', String(Date.now()));
    } catch { /* optional storage */ }
  });
});

const noSideways = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

test('the top of the course page is centred: title, counts, study loop and the coming-soon card', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto('/learn');
  const h1 = page.locator('main h1');
  await expect(h1).toHaveText('Medical-Surgical I');
  await expect(page.getByTestId('curriculum-summary')).toHaveText(/^\s*18 units · \d+ lessons\s*$/);
  const centred = await page.evaluate(() => {
    const mid = window.innerWidth / 2;
    const centre = (selector: string) => {
      const rect = document.querySelector(selector)!.getBoundingClientRect();
      return (rect.left + rect.right) / 2 - mid;
    };
    return [centre('main h1'), centre('[data-testid="curriculum-summary"]'), centre('[data-testid="study-loop"]'), centre('.course-card')];
  });
  for (const offset of centred) expect(Math.abs(offset)).toBeLessThanOrEqual(1.5);
  // The loop sits in no box: no border or panel fill around it.
  const frame = await page.getByTestId('study-loop').evaluate((el) => {
    const parent = getComputedStyle(el.parentElement!);
    return { border: parent.borderTopWidth, shadow: parent.boxShadow };
  });
  expect(frame).toEqual({ border: '0px', shadow: 'none' });
  await expect(page.getByRole('heading', { name: 'Study loop' })).toBeVisible();
  await expect(page.locator('.course-card .course-pill')).toBeVisible();
  await expect(page.locator('.course-card h3')).toContainText(/Unit 1: How to Study For\s*Nursing School/);
  expect(await noSideways(page)).toBe(true);
});

test('the loop is one described image with the six steps and no clickable parts', async ({ page }) => {
  await page.goto('/learn');
  const loop = page.getByRole('img', { name: /^Study loop, six steps in a circle: 1 Watch a short video, 2 Practice with cards and fill-ins, 3 Quiz with a quick check, 4 Adapt with more on what you missed, 5 Test with a timed set, 6 Review later, then back to Watch$/ });
  await expect(loop).toHaveCount(1);
  await expect(loop.locator('.loop-node')).toHaveCount(6);
  await expect(loop.locator('a, button, [tabindex]')).toHaveCount(0);
  const names = await loop.locator('.loop-node-name').allTextContents();
  expect(names).toEqual(['Watch', 'Practice', 'Quiz', 'Adapt', 'Test', 'Review']);
  const hub = await loop.locator('.loop-hub-item').evaluateAll((items) =>
    items.map((item) => [...item.children].map((part) => part.textContent)));
  expect(hub).toEqual([
    ['Step 1 of 6', 'Watch', 'A short video'],
    ['Step 2 of 6', 'Practice', 'Cards and fill-ins'],
    ['Step 3 of 6', 'Quiz', 'A quick check'],
    ['Step 4 of 6', 'Adapt', 'More on what you missed'],
    ['Step 5 of 6', 'Test', 'A timed set'],
    ['Step 6 of 6', 'Review', 'Come back later'],
  ]);
});

test('with motion allowed the ring turns and the centre cycles through the steps', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto('/learn');
  const loop = page.getByTestId('study-loop');
  await expect(loop.locator('.loop-hub-static')).toBeHidden();
  const running = await loop.evaluate((el) => el.getAnimations({ subtree: true }).map((a) => (a as CSSAnimation).animationName).sort());
  expect(running.filter((name) => name === 'loop-glow')).toHaveLength(6);
  expect(running.filter((name) => name === 'loop-hub-show')).toHaveLength(6);
  expect(running.filter((name) => name === 'loop-spin')).toHaveLength(1);
  // Step 1 is lit and named in the centre right away.
  await expect(loop.locator('.loop-hub-item').first()).toHaveCSS('opacity', /^(?!0$)/);
});

test('under reduced motion nothing moves and the centre reads "6 steps / one loop"', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/learn');
  const loop = page.getByTestId('study-loop');
  await expect(loop.locator('.loop-hub-static')).toBeVisible();
  await expect(loop.locator('.loop-hub-static')).toHaveText(/6 steps\s*One loop/);
  await expect(loop.locator('.loop-hub-item').first()).toBeHidden();
  const moving = await loop.evaluate((el) => el.getAnimations({ subtree: true }).filter((a) => a.playState === 'running' && (a as CSSAnimation).animationName?.startsWith('loop-')).length);
  expect(moving).toBe(0);
});

test('the course page top has no accessibility errors and nothing scrolls sideways', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/learn');
  const result = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
  expect(result.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
  expect(await noSideways(page)).toBe(true);
});

const menuButton = (page: Page) => page.getByRole('button', { name: 'open site menu' });
const menu = (page: Page) => page.locator('#site-menu');

for (const route of ['/learn', '/learn/study-skills']) {
  test(`${route}: a round 44 px menu button sits at the left and the logo is centred`, async ({ page }) => {
    await page.goto(route);
    await expect(menuButton(page)).toBeVisible();
    const boxes = await page.evaluate(() => {
      const box = (el: Element) => el.getBoundingClientRect();
      const button = document.querySelector('header [data-menu-open]')!;
      const logo = document.querySelector('header a[aria-label$="home"]')!;
      const b = box(button);
      const l = box(logo);
      return { b: { w: b.width, h: b.height, right: b.right, left: b.left }, l: { left: l.left, right: l.right }, radius: getComputedStyle(button).borderTopLeftRadius, width: window.innerWidth };
    });
    expect(boxes.b.w).toBeGreaterThanOrEqual(43.9);
    expect(boxes.b.h).toBeGreaterThanOrEqual(43.9);
    expect(boxes.b.right).toBeLessThanOrEqual(boxes.l.left);
    expect(Math.abs((boxes.l.left + boxes.l.right) / 2 - boxes.width / 2)).toBeLessThanOrEqual(1.5);
    expect(Number.parseFloat(boxes.radius)).toBeGreaterThanOrEqual(22);
  });
}

test('the menu opens by keyboard, closes on Escape and returns focus to its button', async ({ page }) => {
  await page.goto('/learn');
  await menuButton(page).focus();
  await page.keyboard.press('Enter');
  await expect(menu(page)).toBeVisible();
  await expect(menu(page)).toHaveJSProperty('open', true);
  // The panel has slid in from the left edge.
  await expect.poll(async () => (await menu(page).boundingBox())?.x ?? -999).toBeGreaterThanOrEqual(-0.5);
  expect(await menu(page).evaluate((el) => el.matches(':modal'))).toBe(true);
  await page.keyboard.press('Escape');
  await expect(menu(page)).toBeHidden();
  await expect(menuButton(page)).toBeFocused();
});

test('the menu opens by tap or click, dims the page and closes on a tap outside', async ({ page }) => {
  await page.goto('/learn');
  await menuButton(page).click();
  await expect(menu(page)).toBeVisible();
  const backdrop = await menu(page).evaluate((el) => getComputedStyle(el, '::backdrop').backgroundColor);
  expect(backdrop).not.toBe('rgba(0, 0, 0, 0)');
  // The panel slides in from the left: measure it only once it has arrived, or the "outside" tap can land on the panel.
  await expect.poll(async () => (await menu(page).boundingBox())?.x ?? -999).toBeGreaterThanOrEqual(-0.5);
  const box = (await menu(page).boundingBox())!;
  const width = page.viewportSize()!.width;
  if (box.x + box.width + 10 < width) {
    await page.mouse.click(Math.min(width - 4, box.x + box.width + 8), 300);
    await expect(menu(page)).toBeHidden();
  } else {
    await page.getByRole('button', { name: 'close site menu' }).click();
    await expect(menu(page)).toBeHidden();
  }
});

test('the menu closes with its own close button and keeps focus inside while open', async ({ page }) => {
  await page.goto('/learn');
  await menuButton(page).click();
  await expect(menu(page)).toBeVisible();
  for (let i = 0; i < 12; i++) {
    await page.keyboard.press('Tab');
    expect(await page.evaluate(() => !!document.activeElement?.closest('#site-menu'))).toBe(true);
  }
  await page.getByRole('button', { name: 'close site menu' }).click();
  await expect(menu(page)).toBeHidden();
  await expect(menuButton(page)).toBeFocused();
});

test('the coming-soon lesson page is centred with two 48 px buttons', async ({ page }) => {
  await page.goto('/learn/study-skills');
  const panel = page.locator('[data-coming-soon-panel]');
  test.skip((await panel.count()) === 0, 'this build opens the sample lesson');
  const back = panel.getByRole('link', { name: 'back to learn' });
  const play = panel.getByRole('link', { name: 'play the daily games' });
  for (const link of [back, play]) expect((await link.boundingBox())!.height).toBeGreaterThanOrEqual(47.9);
  await expect(panel.locator('h1')).toHaveCSS('text-align', 'center');
  expect(await noSideways(page)).toBe(true);
});

test('narrow 320 px phones keep all study-loop nodes unclipped and centred inside the loop frame', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto('/learn');
  const fit = await page.evaluate(() => {
    const loop = document.querySelector<HTMLElement>('.study-loop')!;
    const lr = loop.getBoundingClientRect();
    const nodes = [...loop.querySelectorAll<HTMLElement>('.loop-node')].map((node, index) => {
      const r = node.getBoundingClientRect();
      return {
        index: index + 1,
        label: node.textContent?.trim() ?? '',
        left: r.left - lr.left,
        right: lr.right - r.right,
        top: r.top - lr.top,
        bottom: lr.bottom - r.bottom,
        centerOffset: (r.left + r.right) / 2 - (lr.left + lr.right) / 2,
      };
    });
    return nodes;
  });
  expect(fit).toHaveLength(6);
  for (const node of fit) {
    expect(node.left, `node ${node.label} left clipped`).toBeGreaterThanOrEqual(-0.5);
    expect(node.right, `node ${node.label} right clipped`).toBeGreaterThanOrEqual(-0.5);
    expect(node.top, `node ${node.label} top clipped`).toBeGreaterThanOrEqual(-0.5);
    expect(node.bottom, `node ${node.label} bottom clipped`).toBeGreaterThanOrEqual(-0.5);
  }
  expect(Math.abs(fit[0]!.centerOffset)).toBeLessThanOrEqual(1);
  expect(Math.abs(fit[3]!.centerOffset)).toBeLessThanOrEqual(1);
});

test('course practice exam pill and mission CTA stay centred with 44 px target and no card-level lift', async ({ page }) => {
  await page.goto('/learn');
  const examCard = page.locator('[aria-labelledby="course-exam-title"]');
  const pill = examCard.locator('span');
  const missionBtn = page.getByRole('link', { name: 'Support our mission' });
  const centred = await page.evaluate(() => {
    const mid = (el: Element) => {
      const r = el.getBoundingClientRect();
      return (r.left + r.right) / 2;
    };
    const exam = document.querySelector('[aria-labelledby="course-exam-title"]')!;
    const examPill = exam.querySelector('span')!;
    const mission = document.querySelector('[aria-labelledby="mission-title"]')!;
    const missionCta = mission.querySelector('a[href="/support"]')!;
    return {
      pillDelta: Math.abs(mid(examPill) - mid(exam)),
      ctaDelta: Math.abs(mid(missionCta) - mid(mission)),
      hasCardLift: document.querySelector('.featured-lesson')?.classList.contains('lift') ?? false,
    };
  });
  await expect(pill).toHaveText('Coming soon');
  expect(centred.pillDelta).toBeLessThanOrEqual(1.5);
  expect(centred.ctaDelta).toBeLessThanOrEqual(1.5);
  expect(centred.hasCardLift).toBe(false);
  const btnBox = (await missionBtn.boundingBox())!;
  expect(btnBox.width).toBeGreaterThanOrEqual(44);
  expect(btnBox.height).toBeGreaterThanOrEqual(44);
});
