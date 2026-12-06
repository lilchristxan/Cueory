import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { markPanelsSeen } from './clock';
import { expandBodySystem } from './anatomy-lab-panels';

/**
 * The anatomy lab is clean at every size (Christian, 2026-12-02): in each state a student can reach, no control sits
 * on top of another, every control is at least 44 px, nothing scrolls sideways, the top bar reads back / logo /
 * (icons) / gear, and axe finds nothing. Against the test fixture (?fixture).
 */

const axeTags = ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'];

async function openLab(page: Page) {
  await markPanelsSeen(page);
  await page.goto('/preview/anatomy-lab?fixture');
  await page.getByRole('button', { name: 'open the anatomy lab' }).click();
  await page.getByTestId('anatomy-stage').waitFor({ timeout: 20_000 });
  await expect(page.getByRole('slider', { name: /spread structures apart/ })).toBeEnabled({ timeout: 20_000 });
}

/** Opens a panel by its round icon (the bone or the remote) if it is not open yet. */
async function openPanel(page: Page, name: 'body systems' | 'controls') {
  const button = page.getByRole('group', { name: 'panels' }).getByRole('button', { name, exact: true });
  if ((await button.getAttribute('aria-expanded')) === 'false') await button.click();
}
async function closePanel(page: Page, name: 'body systems' | 'controls') {
  const button = page.getByRole('group', { name: 'panels' }).getByRole('button', { name, exact: true });
  if ((await button.getAttribute('aria-expanded')) === 'true') await button.click();
}

/** Every visible control inside the lab: its name, box, and whether something else is drawn on top of its centre. */
async function audit(page: Page) {
  return page.evaluate(() => {
    const lab = document.querySelector('[data-testid="anatomy-page"]')!;
    const controls = [...lab.querySelectorAll<HTMLElement>('button, a[href], input, select, [role="slider"]')];
    const visible = controls.filter((el) => {
      const r = el.getBoundingClientRect();
      const style = getComputedStyle(el);
      return r.width > 0 && r.height > 0 && style.visibility !== 'hidden' && style.display !== 'none' && !el.closest('[hidden]') && !el.closest('.sr-only');
    });
    const clippedAway = (el: HTMLElement) => {
      // A control scrolled out of its own scroller is not on screen.
      const r = el.getBoundingClientRect();
      const cx = r.x + r.width / 2;
      const cy = r.y + r.height / 2;
      for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
        const o = getComputedStyle(p);
        if (/(auto|scroll|hidden|clip)/.test(o.overflowY + o.overflowX)) {
          const pr = p.getBoundingClientRect();
          if (cx < pr.left || cx > pr.right || cy < pr.top || cy > pr.bottom) return true;
        }
      }
      return cx < 0 || cy < 0 || cx > innerWidth || cy > innerHeight;
    };
    const label = (el: HTMLElement) => el.getAttribute('aria-label') || el.textContent?.trim().slice(0, 30) || el.id || el.tagName;
    return visible.filter((el) => !clippedAway(el)).map((el) => {
      const r = el.getBoundingClientRect();
      const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
      const onTop = !!top && (el === top || el.contains(top) || top.contains(el) || !!el.closest('label')?.contains(top));
      const inline = el.tagName === 'A' && !!el.closest('p');
      return { name: label(el), tag: el.tagName, type: (el as HTMLInputElement).type ?? '', w: Math.round(r.width), h: Math.round(r.height), x: r.x, y: r.y, onTop, inline, coveredBy: onTop ? '' : (top ? label(top as HTMLElement) : 'nothing') };
    });
  });
}

async function check(page: Page, state: string) {
  const items = await audit(page);
  expect(items.length, `${state}: controls found`).toBeGreaterThan(3);
  expect(items.filter((i) => !i.onTop).map((i) => `${i.name} (covered by ${i.coveredBy})`), `${state}: controls covered by something else`).toEqual([]);
  // Text links inside a sentence (the source link) and the range slider's own track are the usual exceptions.
  const small = items.filter((i) => !i.inline && i.type !== 'range' && (i.w < 44 || i.h < 44));
  expect(small.map((i) => `${i.name} ${i.w}x${i.h}`), `${state}: controls under 44 px`).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${state}: no sideways scroll`).toBe(true);
  expect(await page.evaluate(() => {
    const page = document.querySelector('[data-testid="anatomy-page"]')!;
    return page.scrollWidth <= page.clientWidth;
  }), `${state}: lab does not overflow sideways`).toBe(true);
  expect((await new AxeBuilder({ page }).withTags(axeTags).analyze()).violations.map((v) => v.id), `${state}: axe`).toEqual([]);
}

test.describe('anatomy lab design quality', () => {
  test('every state is clean: nothing overlaps, 44 px controls, no sideways scroll, axe passes, top bar in order', async ({ page }) => {
    test.setTimeout(120_000);
    await openLab(page);
    const wide = (page.viewportSize()?.width ?? 0) >= 1024;

    // The top bar: back, the logo in the middle, then the icons with the gear last.
    const bar = async () => {
      const box = async (locator: ReturnType<Page['locator']>) => (await locator.boundingBox())!;
      const back = await box(page.getByTestId('anatomy-exit'));
      const logo = await box(page.getByTestId('anatomy-topbar').getByRole('img', { name: 'cueory' }));
      const search = await box(page.getByRole('button', { name: 'search', exact: true }));
      const gear = await box(page.getByRole('button', { name: 'settings', exact: true }));
      expect(back.x + back.width).toBeLessThan(logo.x);
      expect(logo.x + logo.width).toBeLessThan(search.x);
      expect(search.x).toBeLessThan(gear.x);
      const right = page.viewportSize()!.width;
      expect(right - (gear.x + gear.width), 'gear is last, at the right edge').toBeLessThan(40);
      expect(Math.abs(logo.x + logo.width / 2 - right / 2), 'logo is centred').toBeLessThan(2);
      if (wide) {
        const focus = await box(page.getByTestId('anatomy-focus'));
        expect(focus.x).toBeGreaterThan(logo.x + logo.width);
        expect(focus.x).toBeLessThan(search.x);
      } else {
        await expect(page.getByTestId('anatomy-focus')).toBeHidden();
      }
      // No text buttons in the top bar: every control there is a round icon.
      const visibleText = await page.getByTestId('anatomy-topbar').locator('button').evaluateAll((els) =>
        els.map((el) => [...el.childNodes].filter((n) => n.nodeType === 3 || !(n as HTMLElement).classList.contains('sr-only')).map((n) => (n as HTMLElement).innerText ?? n.textContent ?? '').join('').trim()));
      expect(visibleText.every((text) => text === '')).toBe(true);
    };
    await bar();

    await check(page, 'lab open');

    await openPanel(page, 'body systems');
    await expandBodySystem(page);
    await check(page, 'body systems open');

    await page.getByRole('region', { name: 'structures' }).getByRole('button', { name: 'fixture cube A', exact: true }).click();
    if (!wide) await closePanel(page, 'body systems');
    await closePanel(page, 'controls');
    await expect(page.getByRole('region', { name: 'fixture cube A' })).toBeVisible();
    await check(page, 'a part selected');

    await openPanel(page, 'controls');
    await check(page, 'controls open');
    if (!wide) await closePanel(page, 'controls');

    await page.getByRole('button', { name: 'search', exact: true }).click();
    await expect(page.getByRole('searchbox', { name: 'find a structure' })).toBeFocused();
    // Search takes the whole top bar; the pressed toggle remains beside the field.
    const searchGroup = (await page.locator('.lab-topbar-search').boundingBox())!;
    expect(searchGroup.width).toBeGreaterThan(page.viewportSize()!.width * 0.85);
    await check(page, 'search open');
    await page.keyboard.press('Escape');
    await expect(page.getByRole('button', { name: 'search', exact: true })).toBeVisible();
    await bar();

    await page.getByRole('button', { name: 'settings', exact: true }).click();
    await expect(page.getByTestId('anatomy-more')).toBeVisible();
    await expect(page.getByTestId('anatomy-more-close')).toBeVisible();
    await check(page, 'settings open');
  });
});
