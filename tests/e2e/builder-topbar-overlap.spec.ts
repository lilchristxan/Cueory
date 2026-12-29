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

/** The study screen's bar adds "Edit set" beside the shortcuts button, which pushes it in under the centred logo. */
const STUDY_WIDTHS = [320, 360, 390, 430, 768] as const;

for (const colorScheme of ['light', 'dark'] as const) {
  test.describe(`flashcards study bar (${colorScheme})`, () => {
    test.use({ colorScheme });

    test('the logo, the back arrow and the buttons each have their own box', async ({ page }) => {
      for (const width of STUDY_WIDTHS) {
        await page.setViewportSize({ width, height: 840 });
        await openTool(page, TOOLS[0]);
        await page.locator('[data-card-id] [data-control="front"]').first().fill('Sample term');
        await page.locator('[data-card-id] [data-control="back"]').first().fill('Sample definition');
        await page.getByRole('button', { name: 'Study', exact: true }).first().click();
        await expect(page.getByRole('button', { name: 'Edit set' })).toBeVisible();

        const boxes = await page.locator('.fc-bar').evaluate((bar) =>
          [...bar.querySelectorAll('a, button')]
            .map((el) => ({ name: el.getAttribute('aria-label') ?? el.textContent!.trim(), box: el.getBoundingClientRect() }))
            .filter(({ box }) => box.width > 0)
            .map(({ name, box }) => ({ name, left: box.left, right: box.right, top: box.top, bottom: box.bottom })),
        );
        expect(boxes.map((b) => b.name), `${width}px`).toEqual(expect.arrayContaining(['cueory home', 'Keyboard shortcuts', 'Edit set']));

        const overlapping = boxes.flatMap((a, i) =>
          boxes.slice(i + 1)
            .filter((b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom)
            .map((b) => `${a.name} / ${b.name}`),
        );
        expect(overlapping, `${width}px ${colorScheme}`).toEqual([]);
        for (const b of boxes) {
          expect(b.left, `${b.name} at ${width}px`).toBeGreaterThanOrEqual(0);
          expect(b.right, `${b.name} at ${width}px`).toBeLessThanOrEqual(width);
          expect(b.right - b.left, `${b.name} at ${width}px`).toBeGreaterThanOrEqual(44);
          expect(b.bottom - b.top, `${b.name} at ${width}px`).toBeGreaterThanOrEqual(44);
        }
      }
    });
  });
}
