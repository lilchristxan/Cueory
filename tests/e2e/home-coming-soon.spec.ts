import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { isDesktopOfEachEngine } from './projects';

/*
  The Home v3 coming-soon section (src/components/home-v3/ComingSoon.astro, docs/design/home-v3/), on its preview page.
  These tests set their own window sizes (desktop 1440, portrait phone 390, phone landscape 844), so they run once per
  engine. Nothing here submits the form: it posts to Kit.
*/

test.beforeEach(async ({ page }, testInfo) => {
  test.skip(!isDesktopOfEachEngine(testInfo), 'sets its own window sizes: runs once per engine (D-48)');
  await page.addInitScript(() => {
    try {
      localStorage.setItem('cueory-promo-seen', String(Date.now()));
      localStorage.setItem('cueory-signup-popup-seen', String(Date.now()));
    } catch {
      // Storage is blocked: the panel never shows then anyway.
    }
  });
});

const axeTags = ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'];
const sizes = {
  desktop: { width: 1440, height: 900 },
  phone: { width: 390, height: 844 },
  landscape: { width: 844, height: 390 },
};

const card = (page: Page) => page.locator('[data-coming-soon] .soon-card');
const copy = (page: Page) => page.locator('[data-coming-soon] .soon-copy');
const email = (page: Page) => page.locator('#soon-email');
const button = (page: Page) => page.getByRole('button', { name: 'join the list' });

async function open(page: Page, size: { width: number; height: number }) {
  await page.setViewportSize(size);
  await page.goto('/preview/home-coming-soon');
  await card(page).scrollIntoViewIfNeeded();
}

async function box(locator: Locator) {
  const found = await locator.boundingBox();
  if (!found) throw new Error('no box');
  return found;
}

async function noSidewaysScroll(page: Page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
}

async function insideCard(page: Page, parts: Locator[]) {
  const c = await box(card(page));
  for (const part of parts) {
    const b = await box(part);
    expect(b.x).toBeGreaterThanOrEqual(c.x - 0.5);
    expect(b.x + b.width).toBeLessThanOrEqual(c.x + c.width + 0.5);
    expect(b.y).toBeGreaterThanOrEqual(c.y - 0.5);
    expect(b.y + b.height).toBeLessThanOrEqual(c.y + c.height + 0.5);
  }
}

async function buttonFullyInside(page: Page) {
  const [c, b] = await Promise.all([box(card(page)), box(button(page))]);
  // The whole pill and its soft shadow (about 12 px) sit inside the card.
  expect(b.x).toBeGreaterThanOrEqual(c.x + 12);
  expect(b.x + b.width).toBeLessThanOrEqual(c.x + c.width - 12);
  expect(b.y).toBeGreaterThanOrEqual(c.y);
  expect(b.y + b.height).toBeLessThanOrEqual(c.y + c.height);
  // Nothing clips the form or the card, and the gradient is drawn from the border edge so it never repeats a sliver.
  expect(await button(page).evaluate((el) => getComputedStyle(el).backgroundOrigin)).toBe('border-box');
  for (const selector of ['.soon-card', '.soon-form']) {
    expect(await page.locator(selector).evaluate((el) => getComputedStyle(el).overflow)).toBe('visible');
  }
  const form = await box(page.locator('.soon-form'));
  expect(b.x + b.width).toBeLessThanOrEqual(form.x + form.width + 0.5);
}

async function bigEnough(parts: Locator[]) {
  for (const part of parts) {
    const b = await box(part);
    expect(b.height).toBeGreaterThanOrEqual(44);
    expect(b.width).toBeGreaterThanOrEqual(44);
  }
}

test.describe('layout', () => {
  test('desktop 1440: words on the left, field and button on the right in one row, panel centred', async ({ page }) => {
    await open(page, sizes.desktop);
    await expect(page.getByRole('heading', { level: 2, name: 'coming soon' })).toBeVisible();
    await expect(page.getByText('Mental Health I and Med Math are next. Get one email when they open.')).toBeVisible();
    const [c, words, field, join] = await Promise.all([box(card(page)), box(copy(page)), box(email(page)), box(button(page))]);
    expect(c.width).toBeLessThanOrEqual(966.5); // the board's 900 px of content plus 32 px padding each side and the rim
    expect(Math.abs(c.x + c.width / 2 - 720)).toBeLessThan(2);
    expect(field.x).toBeGreaterThan(words.x + words.width - 1);
    expect(join.x).toBeGreaterThan(field.x + field.width - 1);
    expect(Math.abs(field.y + field.height / 2 - (join.y + join.height / 2))).toBeLessThan(2);
    await insideCard(page, [copy(page), email(page), button(page)]);
    await bigEnough([email(page), button(page)]);
    await buttonFullyInside(page);
    await noSidewaysScroll(page);
  });

  test('portrait phone 390: everything stacks, full width, nothing sideways', async ({ page }) => {
    await open(page, sizes.phone);
    const [words, field, join] = await Promise.all([box(copy(page)), box(email(page)), box(button(page))]);
    expect(field.y).toBeGreaterThan(words.y + words.height - 1);
    expect(join.y).toBeGreaterThan(field.y + field.height - 1);
    expect(Math.abs(field.width - join.width)).toBeLessThan(2);
    await insideCard(page, [copy(page), email(page), button(page)]);
    await bigEnough([email(page), button(page)]);
    await buttonFullyInside(page);
    await noSidewaysScroll(page);
  });

  test('phone landscape 844: words left, field and button right, one compact row', async ({ page }) => {
    await open(page, sizes.landscape);
    const [c, words, field, join] = await Promise.all([box(card(page)), box(copy(page)), box(email(page)), box(button(page))]);
    expect(c.width).toBeLessThanOrEqual(662.5); // 620 px of content plus 20 px padding each side and the rim
    expect(field.x).toBeGreaterThan(words.x + words.width - 1);
    expect(join.x).toBeGreaterThan(field.x + field.width - 1);
    expect(Math.abs(field.y + field.height / 2 - (join.y + join.height / 2))).toBeLessThan(2);
    await insideCard(page, [copy(page), email(page), button(page)]);
    await bigEnough([email(page), button(page)]);
    await buttonFullyInside(page);
    await noSidewaysScroll(page);
  });
});

test.describe('anchor, heading size and spacing (the boards)', () => {
  test('is the #signup anchor with the section scroll margin', async ({ page }) => {
    await open(page, sizes.desktop);
    const section = page.locator('section#signup[data-coming-soon]');
    await expect(section).toHaveCount(1);
    await expect(section).toHaveCSS('scroll-margin-top', /^[1-9]/);
  });

  for (const [name, size, heading, top] of [
    ['desktop', sizes.desktop, '30px', '40px'],
    ['phone', sizes.phone, '28px', '28px'],
    ['landscape', sizes.landscape, '24px', '24px'],
  ] as const) {
    test(`${name}: heading ${heading}, ${top} above the panel, nothing below it`, async ({ page }) => {
      await open(page, size);
      await expect(page.locator('#soon-heading')).toHaveCSS('font-size', heading);
      const section = page.locator('[data-coming-soon]');
      await expect(section).toHaveCSS('margin-top', top);
      await expect(section).toHaveCSS('margin-bottom', '0px');
    });
  }

  test('shows no small print under the panel (Christian, 1 Dec 2026; the privacy page explains Kit)', async ({ page }) => {
    await open(page, sizes.desktop);
    await expect(page.getByTestId('soon-help')).toHaveCount(0);
    await expect(page.getByText('unsubscribe any time')).toHaveCount(0);
  });
});

test.describe('keyboard', () => {
  test('Tab reaches the field, then the button, each with a visible focus ring; the field is labelled', async ({ page }) => {
    await open(page, sizes.desktop);
    await expect(page.getByLabel('email address')).toHaveCount(1);
    await email(page).focus();
    await expect(email(page)).toBeFocused();
    const ring = async (target: Locator) =>
      target.evaluate((el) => {
        const s = getComputedStyle(el);
        return (parseFloat(s.outlineWidth) > 0 && s.outlineStyle !== 'none') || s.boxShadow !== 'none';
      });
    expect(await ring(email(page))).toBe(true);
    await page.keyboard.press('Tab');
    await expect(button(page)).toBeFocused();
    expect(await ring(button(page))).toBe(true);
  });

  test('an empty or invalid address is refused by the browser, so nothing is sent', async ({ page }) => {
    await open(page, sizes.desktop);
    let posted = false;
    page.on('request', (request) => {
      if (request.method() === 'POST') posted = true;
    });
    await email(page).fill('not-an-address');
    await button(page).click();
    expect(await email(page).evaluate((el: HTMLInputElement) => el.validity.valid)).toBe(false);
    expect(posted).toBe(false);
  });
});

for (const [theme, scheme] of [['Light', 'light'], ['Evening', 'dark']] as const) {
  test.describe(theme, () => {
    for (const [name, size] of Object.entries(sizes)) {
      test(`passes axe at ${name}`, async ({ page }) => {
        await page.emulateMedia({ colorScheme: scheme });
        await open(page, size);
        const results = await new AxeBuilder({ page }).include('[data-coming-soon]').withTags(axeTags).analyze();
        expect(results.violations).toEqual([]);
      });
    }
  });
}
