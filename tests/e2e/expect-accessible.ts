import AxeBuilder from '@axe-core/playwright';
import { expect, type Page } from '@playwright/test';

const axeTags = ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'];

/** In the open dialog or menu, both by day and by evening: no axe violations, 44 px targets, nothing scrolling sideways. */
export async function expectAccessible(page: Page, role: 'dialog' | 'menu', label: string) {
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
    const result = await new AxeBuilder({ page }).withTags(axeTags).analyze();
    expect(result.violations.map((v) => `${label}, ${colorScheme}, ${v.id}: ${v.nodes.length}`)).toEqual([]);
  }
  const small = await page.getByRole(role).locator('button, a[href], input, textarea').evaluateAll((els) =>
    els.map((el) => ({ name: el.getAttribute('aria-label') || el.id || el.textContent, box: el.getBoundingClientRect() }))
      .filter(({ box }) => box.width > 0 && (box.width < 44 || box.height < 44))
      .map(({ name, box }) => `${name}: ${box.width} x ${box.height}`));
  expect(small, `${label}: targets under 44 px`).toEqual([]);
  const sideways = await page.evaluate(() => [document.documentElement, ...document.querySelectorAll('[role="dialog"], [role="dialog"] *')].filter((el) => el.clientWidth > 0 && (el === document.documentElement || /auto|scroll/.test(getComputedStyle(el).overflowX)) && el.scrollWidth > el.clientWidth).map((el) => el.className));
  expect(sideways, `${label}: sideways scroll`).toEqual([]);
}
