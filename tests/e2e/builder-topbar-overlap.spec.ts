import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

interface ToolSpec {
  name: string;
  path: string;
  logoSelector: string;
  prepare?: (page: Page) => Promise<void>;
}

const TOOLS: ToolSpec[] = [
  {
    name: 'flashcards',
    path: '/cards',
    logoSelector: '.fc-logo',
    prepare: async (page) => {
      await page.getByRole('button', { name: 'New set' }).click();
      await expect(page.getByTestId('flashcards-editor')).toBeVisible();
    },
  },
  {
    name: 'practice-quiz',
    path: '/practice-quiz',
    logoSelector: '.pq-logo',
  },
  {
    name: 'fill-in',
    path: '/fill-in',
    logoSelector: '.fi-logo',
  },
];

const NARROW_DESKTOP_WIDTHS = [600, 640, 660, 700, 768] as const;
const STANDARD_WIDTHS = [390, 820, 1440] as const;

async function openTool(page: Page, tool: ToolSpec) {
  await page.goto(tool.path);
  await page.waitForFunction(() => document.querySelectorAll('astro-island[ssr]').length === 0);
  if (tool.prepare) await tool.prepare(page);
  await expect(page.locator(tool.logoSelector)).toBeVisible();
}

for (const colorScheme of ['light', 'dark'] as const) {
  test.describe(`builder topbar (${colorScheme})`, () => {
    test.use({ colorScheme });

    for (const tool of TOOLS) {
      test(`${tool.name}: logo does not overlap actions and meets target-size at 600-700px`, async ({ page }) => {
        for (const width of NARROW_DESKTOP_WIDTHS) {
          await page.setViewportSize({ width, height: 840 });
          await openTool(page, tool);

          const result = await page.evaluate((logoSelector) => {
            const logo = document.querySelector(logoSelector)?.getBoundingClientRect();
            const keys = document.querySelector('button[aria-label="Keyboard shortcuts"]')?.getBoundingClientRect();
            const overlaps = Boolean(
              logo &&
              keys &&
              logo.width > 0 &&
              keys.width > 0 &&
              !(logo.right <= keys.left || keys.right <= logo.left || logo.bottom <= keys.top || keys.bottom <= logo.top),
            );
            return { overlaps };
          }, tool.logoSelector);

          expect(result.overlaps, `${tool.name} overlaps at ${width}px (${colorScheme})`).toBe(false);

          const axe = await new AxeBuilder({ page }).withRules(['target-size']).analyze();
          expect(axe.violations, `${tool.name} target-size at ${width}px (${colorScheme})`).toEqual([]);
        }
      });

      test(`${tool.name}: meets target-size at phone, tablet, and desktop`, async ({ page }) => {
        for (const width of STANDARD_WIDTHS) {
          await page.setViewportSize({ width, height: 840 });
          await openTool(page, tool);

          const axe = await new AxeBuilder({ page }).withRules(['target-size']).analyze();
          expect(axe.violations, `${tool.name} target-size at ${width}px (${colorScheme})`).toEqual([]);
        }
      });
    }
  });
}
