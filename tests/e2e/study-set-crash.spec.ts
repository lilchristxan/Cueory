import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { markPanelsSeen } from './clock';
import { isDesktopOfEachEngine } from './projects';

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
/**
 * What the page has logged as errors so far. The words are read from the error itself, because Firefox's console text for an
 * error object says only that it is one.
 */
function errorsLogged(page: Page): string[] {
  const logged: string[] = [];
  page.on('console', (line) => {
    if (line.type() !== 'error') return;
    void Promise.all(line.args().map((arg) => arg.evaluate((value: unknown) => (value instanceof Error ? value.message : String(value)))))
      .then((words) => logged.push(words.join(' ') || line.text()), () => logged.push(line.text()));
  });
  return logged;
}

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
      if (!(await row.isVisible())) await page.getByRole('button', { name: /pages and search|expand sidebar/i }).first().click();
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

/** Sets with something each tool can add. */
const foreign_ = JSON.stringify({ ...JSON.parse(foreign), items: ['apple', 'pear', 'red', 'blue'].flatMap((word, i) => {
  const base = { ...JSON.parse(foreign).items[0], id: `t${i}` };
  const { front: _front, back: _back, ...rest } = base;
  return [
    { ...base, front: word, back: `back of ${word}` },
    { ...rest, id: `c${i}`, kind: 'cloze', text: `Here is [[${word}]].`, distractors: [] },
  ];
}) });
const note_ = JSON.stringify({ ...JSON.parse(foreign), items: [{ id: 'n1', kind: 'note', status: 'draft', tags: [], sourceIds: [], created: '2026-12-18T17:00:00Z', updated: '2026-12-18T17:00:00Z', title: 'Another page', doc: null, courseId: 'fundamentals', trashed: false }] });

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

    test('Try again brings back what was pasted, also when the paste itself is the cause', async ({ page }) => {
      await tool.openImport(page);
      await importDialog(page).getByRole('tab', { name: 'Paste' }).click();
      const paste = importDialog(page).getByRole('textbox').first();
      await break_(page, 'structuredClone');
      await paste.fill(foreign);
      const again = note(page).getByRole('button', { name: 'Try again' });
      await again.click();
      // It failed again on the same words, so the third time it shows them without reading them.
      await again.click();
      await expect(paste).toHaveValue(foreign);
      await expect(importDialog(page).getByRole('alert')).toHaveText('This could not be read. Change it, or choose a file.');
      await mend(page);
      await paste.fill(`${foreign} `);
      await expect(importDialog(page).getByRole('alert')).toHaveCount(0);
      await expect(importDialog(page).locator('.ss-report')).toBeVisible();
      await tool.kept(page);
    });

    test('a file that fails twice is put away, and the dialog says so', async ({ page }) => {
      await tool.openImport(page);
      const input = importDialog(page).locator('input[type="file"]');
      const chosen = { name: 'set.cueory.json', mimeType: 'application/json', buffer: Buffer.from(foreign) };
      await importDialog(page).getByRole('tab', { name: 'Paste' }).click();
      await importDialog(page).getByRole('textbox').first().fill('Pasted first');
      await importDialog(page).getByRole('tab', { name: 'File' }).click();
      await break_(page, 'structuredClone');
      await input.setInputFiles(chosen);
      await note(page).getByRole('button', { name: 'Try again' }).click();
      await note(page).getByRole('button', { name: 'Try again' }).click();
      await expect(importDialog(page).getByRole('tab', { name: 'File' })).toHaveAttribute('aria-selected', 'true');
      await expect(importDialog(page).getByRole('alert')).toHaveText('That file could not be read.');
      await mend(page);
      // What was pasted was not the cause, so it is read as before.
      await importDialog(page).getByRole('tab', { name: 'Paste' }).click();
      await expect(importDialog(page).getByRole('textbox').first()).toHaveValue('Pasted first');
      await expect(importDialog(page).getByText('This could not be read. Change it, or choose a file.')).toHaveCount(0);
      await importDialog(page).getByRole('tab', { name: 'File' }).click();
      await input.setInputFiles(chosen);
      await expect(importDialog(page).locator('.ss-report')).toBeVisible();
      await expect(importDialog(page).getByText('That file could not be read.')).toHaveCount(0);
      await tool.kept(page);
    });

    test('a failure in the Import button, or while a file is chosen, is said and leaves everything', async ({ page }) => {
      const logged = errorsLogged(page);
      await tool.openImport(page);
      await importDialog(page).getByRole('tab', { name: 'File' }).click();
      await page.evaluate(() => {
        const size = Object.getOwnPropertyDescriptor(Blob.prototype, 'size')!;
        Object.defineProperty(Blob.prototype, 'size', { configurable: true, get() { Object.defineProperty(Blob.prototype, 'size', size); throw new Error('forced by the test'); } });
      });
      const chosen = { name: 'set.cueory.json', mimeType: 'application/json', buffer: Buffer.from(name === 'notebook' ? note_ : foreign_) };
      const input = importDialog(page).locator('input[type="file"]');
      await input.setInputFiles(chosen);
      await expect(importDialog(page).getByRole('alert')).toHaveText('That file could not be read.');
      await input.setInputFiles(chosen);
      const add = importDialog(page).getByRole('button', { name: /^Import \d/ });
      await expect(add).toBeVisible();
      // From the click on, the first list the button goes through throws, once.
      await page.evaluate(() => {
        document.addEventListener('click', () => {
          const { map } = Array.prototype;
          Array.prototype.map = () => { Array.prototype.map = map; throw new Error('forced by the test'); };
        }, { capture: true, once: true });
      });
      await add.click();
      await expect(importDialog(page).getByRole('alert')).toHaveText('This could not be added. Try again.');
      await expect.poll(() => logged.filter((text) => text.includes('forced by the test')).length).toBeGreaterThanOrEqual(2);
      await tool.kept(page);
      await add.click();
      await expect(importDialog(page)).toHaveCount(0);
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

    test('a crash message goes away with the edit view, and there is never more than one', async ({ page }) => {
      const messages = page.locator('.study-set-loading');
      await break_(page, 'randomUUID');
      await tool.openImport(page);
      await expect(note(page)).toBeVisible();
      await mend(page);
      await break_(page, 'getRandomValues');
      await openSwitcher(page);
      await expect(note(page)).toBeVisible();
      await expect(messages).toHaveCount(1);
      await mend(page);
      await break_(page, 'randomUUID');
      await tool.openImport(page);
      await expect.poll(() => messages.count()).toBe(1);
      await expect(note(page)).toBeVisible();
      await mend(page);
      await page.getByRole('button', { name: /^(Study|Take quiz)$/ }).first().click();
      await expect(page.getByRole('button', { name: /^(Study|Take quiz)$/ })).toHaveCount(0);
      await expect(messages).toHaveCount(0);
      await page.getByRole('button', { name: /^(Edit set|Edit quiz|Back to editing)$/ }).first().click();
      await tool.kept(page);
      await expect(messages).toHaveCount(0);
    });

    test('a second crash in a row clears the changes made in the switcher, and says so', async ({ page }) => {
      await openSwitcher(page);
      const edit = switcher(page).getByRole('button', { name: 'Edit what we filled in' });
      // A tool that fills something in, for each builder.
      const mode = switcher(page).getByRole('radio', { name: name === 'fill-in' ? 'Cards' : 'Fill-in' });
      await mode.check();
      await edit.first().click();
      await switcher(page).locator('form textarea').first().fill('Changed here [[word]]');
      await switcher(page).getByRole('button', { name: 'Done' }).click();
      await page.keyboard.press('Escape');
      await break_(page, 'getRandomValues');
      await openSwitcher(page);
      await expect(note(page)).toContainText('Your work is still here.');
      await note(page).getByRole('button', { name: 'Try again' }).click();
      await expect(note(page)).toContainText('Something went wrong. Your set is still here. Changes made in the study options were cleared.');
      await tool.kept(page);
      await mend(page);
      await note(page).getByRole('button', { name: 'Try again' }).click();
      await mode.check();
      await expect(edit.first()).toBeVisible();
      await expect(switcher(page).getByText('Changed here')).toHaveCount(0);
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

/** Fill-in and the notebook add a file that is fine as it is without opening the dialog, so a failure there is theirs to say. */
for (const { name, input, chosen, message } of [
  {
    name: 'fill-in', input: 'Import CSV file', message: (page: Page) => page.locator('.fi-error'),
    chosen: { name: 'lines.csv', mimeType: 'text/csv', buffer: Buffer.from('From the file [[here]].\r\n') },
  },
  {
    name: 'notebook', input: 'Import notebook file', message: (page: Page) => page.locator('.nb-side [role="alert"]'),
    chosen: { name: 'page.md', mimeType: 'text/markdown', buffer: Buffer.from('# From the file\n\nWords.') },
  },
]) {
  test(`${name}: a failure while a file goes in without the dialog is said, and leaves the work and focus`, async ({ page }) => {
    const tool = TOOLS[name]!;
    const logged = errorsLogged(page);
    await markPanelsSeen(page);
    await page.goto(tool.path);
    await page.waitForFunction(() => document.querySelectorAll('astro-island[ssr]').length === 0);
    await tool.write(page);
    if (name === 'notebook' && !(await page.getByRole('button', { name: 'Export all' }).isVisible())) await page.getByRole('button', { name: /pages and search|expand sidebar/i }).first().click();
    const opener = name === 'notebook' ? page.getByRole('button', { name: 'Export all' }) : page.getByRole('button', { name: 'More options' });
    await opener.focus();
    const file = page.getByLabel(input, { exact: true });

    // While the file is read.
    await page.evaluate(() => {
      const size = Object.getOwnPropertyDescriptor(Blob.prototype, 'size')!;
      Object.defineProperty(Blob.prototype, 'size', { configurable: true, get() { Object.defineProperty(Blob.prototype, 'size', size); throw new Error('forced by the test'); } });
    });
    await file.setInputFiles(chosen);
    await expect(message(page)).toHaveText('That file could not be read.');
    await tool.kept(page);
    await expect(opener).toBeFocused();

    // While what it says is worked out.
    await break_(page, 'structuredClone');
    await file.setInputFiles({ name: 'set.cueory.json', mimeType: 'application/json', buffer: Buffer.from(foreign) });
    await expect(message(page)).toHaveText('That file could not be read.');
    await mend(page);
    await tool.kept(page);
    await expect(opener).toBeFocused();

    // While it is added: the list the tool goes through then holds what came from the file.
    await page.evaluate(() => {
      const list = Array.prototype as unknown as Record<string, (...args: unknown[]) => unknown>;
      for (const key of ['some', 'find']) {
        const real = list[key]!;
        list[key] = function broken(this: unknown[], ...args: unknown[]) {
          const [first] = this as Array<{ segs?: unknown; courseId?: unknown } | undefined>;
          if (first && typeof first === 'object' && (first.segs || first.courseId) && JSON.stringify(first).includes('From the file')) {
            list[key] = real;
            throw new Error('forced by the test');
          }
          return real.apply(this, args);
        };
      }
    });
    await file.setInputFiles(chosen);
    await expect(message(page)).toHaveText('This could not be added. Try again.');
    await tool.kept(page);
    await expect(opener).toBeFocused();
    await expect(page.getByText('From the file')).toHaveCount(0);
    await expect.poll(() => logged.filter((text) => text.includes('forced by the test')).length).toBe(3);

    await file.setInputFiles(chosen);
    await expect(message(page).filter({ hasText: 'could not' })).toHaveCount(0);
    await expect(page.getByText('From the file').or(page.locator('input[value="From the file"], textarea')).first()).toBeAttached();
  });
}

test('an export that cannot be saved says so, and the dialog and focus stay', async ({ page }) => {
  const tool = TOOLS.cards!;
  const logged = errorsLogged(page);
  await page.goto(tool.path);
  await page.waitForFunction(() => document.querySelectorAll('astro-island[ssr]').length === 0);
  await tool.write(page);
  await tool.openImport(page);
  await importDialog(page).getByRole('tab', { name: 'Export' }).click();
  const save = importDialog(page).getByRole('button', { name: 'Save as JSON' });
  await page.evaluate(() => {
    const real = URL.createObjectURL;
    URL.createObjectURL = () => { URL.createObjectURL = real; throw new Error('forced by the test'); };
  });
  const said = new Promise<string>((resolve) => page.once('dialog', (box) => { resolve(box.message()); void box.accept(); }));
  await save.press('Enter');
  expect(await said).toBe('The file could not be saved. Try again.');
  await expect.poll(() => logged.filter((text) => text.includes('forced by the test')).length).toBe(1);
  await expect(importDialog(page)).toBeVisible();
  await expect(save).toBeFocused();
  const [saved] = await Promise.all([page.waitForEvent('download'), save.press('Enter')]);
  expect(saved.suggestedFilename()).toContain('.cueory.json');
  await page.keyboard.press('Escape');
  await tool.kept(page);
});

for (const { name, item, menu } of [
  { name: 'cards', item: 'CSV', menu: 'More actions' },
  { name: 'practice quiz', item: 'CSV', menu: 'More actions' },
  { name: 'fill-in', item: 'Export CSV', menu: 'More options' },
]) {
  test(`${name}: ${item} in the menu says when the file cannot be saved`, async ({ page }) => {
    const tool = TOOLS[name]!;
    const logged = errorsLogged(page);
    await markPanelsSeen(page);
    await page.goto(tool.path);
    await page.waitForFunction(() => document.querySelectorAll('astro-island[ssr]').length === 0);
    await tool.write(page);
    await page.evaluate(() => {
      const real = URL.createObjectURL;
      URL.createObjectURL = () => { URL.createObjectURL = real; throw new Error('forced by the test'); };
    });
    const said: string[] = [];
    page.once('dialog', (box) => { said.push(box.message()); void box.accept(); });
    const save = async () => {
      await page.getByRole('button', { name: menu }).click();
      await page.getByRole('menuitem', { name: item, exact: true }).click();
    };
    await save();
    await expect.poll(() => said).toEqual(['The file could not be saved. Try again.']);
    await expect.poll(() => logged.filter((text) => text.includes('forced by the test')).length).toBe(1);
    await expect(page.getByRole('button', { name: menu })).toBeFocused();
    await tool.kept(page);
    const [saved] = await Promise.all([page.waitForEvent('download'), save()]);
    expect(saved.suggestedFilename()).toMatch(/\.csv$/);
  });
}

for (const name of ['cards', 'practice quiz', 'fill-in']) {
  const openMenu = async (page: Page) => {
    const tool = TOOLS[name]!;
    await markPanelsSeen(page);
    await page.goto(tool.path);
    await page.waitForFunction(() => document.querySelectorAll('astro-island[ssr]').length === 0);
    await tool.write(page);
    await page.getByRole('button', { name: tool.menu! }).click();
    await expect(page.getByRole('menuitem', { name: 'Study this set as…' })).toBeVisible();
  };

  // Keep every four-pixel viewport in the axe sweep, but split the long scan into bounded groups.
  const widths = [...Array.from({ length: 134 }, (_, i) => 768 + 4 * i), 1354, 1366, 1388, 1440, 1456, 1476, 1564];
  const widthGroupSize = 35;
  for (let offset = 0; offset < widths.length; offset += widthGroupSize) {
    const widthGroup = widths.slice(offset, offset + widthGroupSize);
    test(name + ': the open menu leaves no sliver of a button, widths ' + widthGroup[0] + '–' + widthGroup[widthGroup.length - 1], async ({ page }, info) => {
      test.skip(!isDesktopOfEachEngine(info), 'sets its own window sizes');
      test.setTimeout(180_000);
      await openMenu(page);
      const bad: string[] = [];
      for (const width of widthGroup) {
        await page.setViewportSize({ width, height: 1000 });
        const result = await new AxeBuilder({ page }).withRules(['target-size']).analyze();
        bad.push(...result.violations.flatMap((v) => v.nodes.map((node) => width + ': ' + node.target.join(' '))));
      }
      expect(bad).toEqual([]);
      await expect(page.getByRole('menu')).toBeVisible();
    });
  }

  test(`${name}: the open menu is as wide as the other builders' and stays on the screen, each label on one line`, async ({ page }) => {
    await openMenu(page);
    const own = page.viewportSize()!;
    for (const width of own.width === 390 ? [320, 390] : [own.width]) {
      await page.setViewportSize({ width, height: own.height });
      const box = (await page.getByRole('menu').boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(width);
      // On a wide window the width settles to within half a button of 340.
      if (width === 1440) expect(Math.abs(box.width - 340)).toBeLessThanOrEqual(22);
      else expect(box.width).toBe(Math.min(340, width - 32));
      const lines = await page.getByRole('menuitem').evaluateAll((items) => items.map((item) => {
        const label = document.createRange();
        label.selectNode([...item.childNodes].find((node) => node.nodeType === Node.TEXT_NODE)!);
        return label.getClientRects().length;
      }));
      expect(lines).toEqual(lines.map(() => 1));
    }
  });
}

test('import and export that fail to load can be opened again', async ({ page }) => {
  const tool = TOOLS.cards!;
  await page.goto(tool.path);
  await page.waitForFunction(() => document.querySelectorAll('astro-island[ssr]').length === 0);
  await tool.write(page);
  // The loader looks at the page's own links before it asks for anything, so this fails at once, not later.
  await page.evaluate(() => {
    document.addEventListener('click', () => {
      const real = document.getElementsByTagName;
      document.getElementsByTagName = () => { document.getElementsByTagName = real; throw new Error('forced by the test'); };
    }, { capture: true, once: true });
  });
  const said = new Promise<string>((resolve) => page.once('dialog', (box) => { resolve(box.message()); void box.accept(); }));
  await tool.openImport(page);
  expect(await said).toContain('could not open');
  await tool.openImport(page);
  await expect(importDialog(page)).toBeVisible();
  await tool.kept(page);
});
