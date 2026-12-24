import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { markPanelsSeen } from './clock';

/**
 * A crash inside the import and export dialog or "Study this set as..." closes only that part. The builder, and what the
 * student wrote and has not saved, stay as they were. The crash is forced by making something the part calls throw.
 */
const axeTags = ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'];
const WORK = 'Written and not saved';

interface Tool {
  path: string;
  /** Writes something that is nowhere else. */
  write: (page: Page) => Promise<void>;
  kept: (page: Page) => Promise<void>;
  openImport: (page: Page) => Promise<void>;
  menu?: string;
}

const field = (page: Page, name: string | RegExp) => page.getByRole('textbox', { name }).first();
const importButton = async (page: Page) => page.getByRole('button', { name: 'Import', exact: true }).click();

const TOOLS: Record<string, Tool> = {
  cards: {
    path: '/cards',
    write: async (page) => {
      await page.getByRole('button', { name: 'New set' }).click();
      for (const [i, text] of [WORK, 'red', 'pear', 'blue'].entries()) {
        if (i === 3) await page.getByRole('button', { name: 'Add card' }).click();
        await page.locator('[data-control="front"]').nth(i).fill(text);
        await page.locator('[data-control="back"]').nth(i).fill(`back ${i}`);
      }
    },
    kept: async (page) => expect(page.locator('[data-control="front"]').first()).toHaveValue(WORK),
    openImport: importButton,
    menu: 'More actions',
  },
  'practice quiz': {
    path: '/practice-quiz',
    write: async (page) => {
      await field(page, /^Question/).fill(WORK);
      await page.getByRole('textbox', { name: /choice/i }).nth(0).fill('apple');
      await page.getByRole('textbox', { name: /choice/i }).nth(1).fill('red');
      await page.getByRole('checkbox').first().click();
    },
    kept: async (page) => expect(field(page, /^Question/)).toHaveValue(WORK),
    openImport: importButton,
    menu: 'More actions',
  },
  'fill-in': {
    path: '/fill-in',
    write: async (page) => {
      await page.locator('input[type="file"]').setInputFiles({ name: 'lines.csv', mimeType: 'text/csv', buffer: Buffer.from(`${WORK} [[here]].\r\n`) });
      await expect(page.locator('[data-line]')).toContainText(WORK);
    },
    kept: async (page) => expect(page.locator('[data-line]').first()).toContainText(WORK),
    openImport: async (page) => {
      await page.getByRole('button', { name: 'More options' }).click();
      await page.getByRole('menuitem', { name: 'Export study set' }).click();
    },
    menu: 'More options',
  },
  notebook: {
    path: '/notebook?preview=1',
    write: async (page) => {
      await expect(page.locator('.nb-prose')).toBeVisible();
      await page.getByLabel('Page title').fill(WORK);
    },
    kept: async (page) => expect(page.getByLabel('Page title')).toHaveValue(WORK),
    openImport: async (page) => {
      const row = page.getByRole('button', { name: 'Export all' });
      if (!(await row.isVisible())) await page.getByRole('button', { name: 'Pages and search' }).first().click();
      await row.click();
    },
  },
};

/** A study set that every tool has to convert, so opening it runs the whole reader. */
const foreign = JSON.stringify({
  format: 'cueory-study-set', version: 1, id: 'set-neutral-01', title: 'Neutral words', description: '', language: 'en', created: '2026-12-18T17:00:00Z',
  updated: '2026-12-18T17:00:00Z', author: { name: '', origin: 'user' }, sample: false, scope: { course: '', module: '', objectives: [] }, tags: [], sources: [], assets: [],
  items: [{ id: 't1', kind: 'term', status: 'draft', tags: [], sourceIds: [], created: '2026-12-18T17:00:00Z', updated: '2026-12-18T17:00:00Z', front: 'apple', back: 'fruit' }],
});

/** Makes one browser function throw, and puts it back. */
const break_ = (page: Page, name: 'randomUUID' | 'getRandomValues' | 'structuredClone' | 'normalize') => page.evaluate((key) => {
  const owner = (key === 'structuredClone' ? window : key === 'normalize' ? String.prototype : crypto) as unknown as Record<string, unknown>;
  const real = owner[key];
  Object.defineProperty(owner, key, { configurable: true, writable: true, value: () => { throw new Error('forced by the test'); } });
  (window as unknown as { mend: () => void }).mend = () => Object.defineProperty(owner, key, { configurable: true, writable: true, value: real });
}, name);
const mend = (page: Page) => page.evaluate(() => (window as unknown as { mend: () => void }).mend());

const note = (page: Page) => page.getByTestId('study-crash');
const importDialog = (page: Page) => page.getByTestId('study-set-dialog');
const switcher = (page: Page) => page.getByRole('dialog', { name: 'Study this set as' });

async function closedCleanly(page: Page, tool: Tool) {
  await expect(note(page)).toContainText('Something went wrong. Your work is still here.');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await tool.kept(page);
  await expect.poll(() => page.evaluate(() => document.activeElement !== document.body && document.activeElement !== null)).toBe(true);
}

for (const [name, tool] of Object.entries(TOOLS)) {
  test.describe(name, () => {
    test.beforeEach(async ({ page }) => {
      await markPanelsSeen(page);
      await page.goto(tool.path);
      await page.waitForFunction(() => document.querySelectorAll('astro-island[ssr]').length === 0);
      await tool.write(page);
    });

    test('a crash as import and export opens leaves the work, and Try again opens it', async ({ page }) => {
      await break_(page, 'randomUUID');
      await tool.openImport(page);
      await closedCleanly(page, tool);
      const result = await new AxeBuilder({ page }).withTags(axeTags).analyze();
      expect(result.violations.map((v) => v.id)).toEqual([]);
      await mend(page);
      await note(page).getByRole('button', { name: 'Try again' }).click();
      await expect(importDialog(page)).toBeVisible();
      await expect(note(page)).toHaveCount(0);
      await page.keyboard.press('Escape');
      await expect(importDialog(page)).toHaveCount(0);
      await tool.kept(page);
    });

    test('a crash while reading an import leaves the work', async ({ page }) => {
      await tool.openImport(page);
      await importDialog(page).getByRole('tab', { name: 'Paste' }).click();
      await break_(page, 'structuredClone');
      await importDialog(page).getByRole('textbox').first().fill(foreign);
      await closedCleanly(page, tool);
      await note(page).getByRole('button', { name: 'Close' }).click();
      await expect(note(page)).toHaveCount(0);
      await tool.kept(page);
    });

    if (!tool.menu) return;
    const menu = tool.menu;
    const openSwitcher = async (page: Page) => {
      await page.getByRole('button', { name: menu }).click();
      await page.getByRole('menuitem', { name: 'Study this set as…' }).click();
    };

    test('a crash as the switcher opens leaves the work, gives focus back, and Try again opens it', async ({ page }) => {
      await break_(page, 'getRandomValues');
      await openSwitcher(page);
      await closedCleanly(page, tool);
      await expect(page.getByRole('button', { name: menu })).toBeFocused();
      await mend(page);
      await note(page).getByRole('button', { name: 'Try again' }).click();
      await expect(switcher(page)).toBeVisible();
      await expect(note(page)).toHaveCount(0);
    });

    test('a crash while choosing a tool leaves the work', async ({ page }) => {
      await openSwitcher(page);
      await expect(switcher(page)).toBeVisible();
      await break_(page, 'structuredClone');
      await switcher(page).getByRole('radio').last().click({ force: true });
      await closedCleanly(page, tool);
      await expect(page.getByRole('button', { name: menu })).toBeFocused();
    });

    test('a crash while studying shows the builder again with the work in it', async ({ page }) => {
      const sheets = () => page.locator('link[rel="stylesheet"]').count();
      const before = await sheets();
      await openSwitcher(page);
      await switcher(page).getByRole('radio', { name: 'Learn' }).check();
      await switcher(page).getByRole('button', { name: 'Study', exact: true }).click();
      await page.getByRole('button', { name: 'Show answer' }).click();
      await break_(page, 'normalize');
      await page.getByRole('button', { name: 'Next card' }).click();
      await closedCleanly(page, tool);
      await expect(page.getByRole('button', { name: menu })).toBeFocused();
      expect(await sheets()).toBe(before);
    });
  });
}
