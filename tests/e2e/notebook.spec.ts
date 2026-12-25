import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Locator, type Page, type TestInfo } from '@playwright/test';
import { markPanelsSeen } from './clock';
import { sizeOf } from './projects';

/**
 * The notebook editor (/notebook). Nothing is saved, so every test starts from a fresh page. The editor opens without an
 * account on test builds with ?preview=1; a plain visit (signed out) shows only the Sign in button.
 */
const axeTags = ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'];

async function openEditor(page: Page) {
  await markPanelsSeen(page);
  await page.goto('/notebook?preview=1');
  await expect(page.locator('.nb-prose')).toBeVisible();
  await page.waitForFunction(() => document.querySelectorAll('astro-island[ssr]').length === 0);
}

async function write(page: Page, text: string) {
  await page.locator('.nb-prose').click();
  await page.keyboard.type(text);
}

const editor = (page: Page) => page.locator('.nb-prose');

/**
 * Below 64rem (the portrait tablet, 820 px) the Pages sidebar is a drawer, as on the phone: it starts closed and closes
 * again after a page opens. The approved Notebook designs show the docked sidebar at 1440 and the phone drawer at 390,
 * so the tablet follows the drawer. Open it with its real header button whenever it is not showing; a docked sidebar is
 * left alone. Every assertion still runs against the same visible sidebar.
 */
/** Dismisses the tablet drawer the way a student does, by tapping the dimmed page beside it; nothing happens when docked. */
async function closeDrawer(page: Page) {
  const scrim = page.locator('.nb-scrim');
  if ((await scrim.count()) === 0) return;
  const { width, height } = page.viewportSize()!;
  await scrim.click({ position: { x: width - 8, y: Math.round(height / 2) } });
  await expect(scrim).toHaveCount(0);
}

async function ensureSidebarOpen(page: Page) {
  const side = page.getByRole('navigation', { name: 'Pages' });
  if (await side.isVisible()) return side;
  await page.getByRole('button', { name: 'Expand sidebar' }).click();
  await expect(side).toBeVisible();
  return side;
}

test('signed out: the one Sign in button, nothing else to do', async ({ page }) => {
  await markPanelsSeen(page);
  await page.goto('/notebook');
  await expect(page.getByRole('link', { name: 'Sign in' })).toBeVisible();
  await expect(page.getByRole('heading', { level: 1, name: 'Notebook' })).toHaveCount(1);
  await expect(page.locator('.nb-prose')).toHaveCount(0);
  const result = await new AxeBuilder({ page }).withTags(axeTags).analyze();
  expect(result.violations.map((v) => `${v.id}: ${v.nodes.length}`)).toEqual([]);
});

test('a new page opens empty, takes a title and shows in the sidebar and breadcrumb', async ({ page }, info) => {
  test.skip(sizeOf(info) === 'phone', 'the sidebar and breadcrumb are the desktop layout');
  await openEditor(page);
  await expect(page.getByRole('navigation', { name: 'Breadcrumb' })).toContainText('Untitled');
  await ensureSidebarOpen(page);
  await page.getByRole('button', { name: 'New page' }).click();
  const title = page.getByRole('textbox', { name: 'Page title' });
  await expect(title).toBeFocused();
  await page.keyboard.type('Week 1 notes');
  await expect(page.getByRole('navigation', { name: 'Breadcrumb' })).toContainText('Week 1 notes');
  await page.keyboard.press('Enter');
  await expect(editor(page)).toBeFocused();
  // The drawer closed when the page opened; reopen it (by its button on the tablet) to check the row.
  await expect((await ensureSidebarOpen(page)).getByRole('button', { name: 'Week 1 notes', exact: true })).toHaveAttribute('aria-current', 'page');
});

test('a child waits for its unsaved parent before the first save', async ({ page }) => {
  await page.addInitScript(() => {
    const state: { saved: Array<{ id: string; parentId: string | null }>; childBeforeParent: boolean } = {
      saved: [],
      childBeforeParent: false,
    };
    const target = window as Window & {
      __notebookParentSave?: typeof state;
      __cueoryNotebookStore?: { savePage: (item: { id: string; parentId: string | null }) => Promise<void> };
    };
    target.__notebookParentSave = state;
    target.__cueoryNotebookStore = {
      async savePage(item) {
        if (item.parentId && !state.saved.some((saved) => saved.id === item.parentId)) {
          state.childBeforeParent = true;
          throw new Error('parent has not been saved');
        }
        state.saved.push({ id: item.id, parentId: item.parentId });
      },
    };
  });
  await openEditor(page);

  await page.getByRole('button', { name: 'Page menu' }).click();
  await page.getByRole('menuitem', { name: 'Add page inside' }).click();
  await page.getByRole('textbox', { name: 'Page title' }).fill('Child note');

  await expect.poll(() => page.evaluate(() => (window as Window & { __notebookParentSave?: { saved: unknown[] } }).__notebookParentSave?.saved.length ?? 0)).toBe(2);
  const state = await page.evaluate(() => (window as Window & { __notebookParentSave?: { saved: Array<{ id: string; parentId: string | null }>; childBeforeParent: boolean } }).__notebookParentSave);
  expect(state?.childBeforeParent).toBe(false);
  expect(state?.saved[0]?.parentId).toBeNull();
  expect(state?.saved[1]?.parentId).toBe(state?.saved[0]?.id);
});

test('the + button and the / menu add blocks; the menu filters as you type', async ({ page }, info) => {
  test.skip(sizeOf(info) === 'phone', 'the phone adds blocks from its bottom bar');
  await openEditor(page);
  await write(page, 'Mixing');
  await page.keyboard.press('Enter');
  await page.keyboard.type('/head');
  const menu = page.getByRole('menu', { name: 'Add a block' });
  await expect(menu.getByRole('menuitem')).toHaveText(['H1Heading 1', 'H2Heading 2', 'H3Heading 3']);
  await page.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);
  await page.keyboard.press('Backspace');
  await page.keyboard.press('Backspace');
  await page.keyboard.press('Backspace');
  await page.keyboard.press('Backspace');
  await page.keyboard.press('Backspace');
  await page.keyboard.press('Enter');
  await page.keyboard.type('/head');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Second heading');
  await expect(editor(page).locator('h2')).toHaveText('Second heading');

  // The + beside a block opens the same menu on a new line below it.
  await page.keyboard.press('Enter');
  await editor(page).locator('h2').hover();
  await page.getByRole('button', { name: 'Add block below' }).click();
  await expect(menu).toBeVisible();
  await menu.getByRole('menuitem', { name: 'To-do' }).click();
  await page.keyboard.type('Print the handout');
  await expect(editor(page).locator('ul[data-type="taskList"]')).toContainText('Print the handout');
});

test('silent markdown shortcuts turn the line into a block', async ({ page }) => {
  await openEditor(page);
  await editor(page).click();
  const cases: Array<[string, string]> = [['# ', 'h1'], ['## ', 'h2'], ['### ', 'h3'], ['- ', 'ul > li'], ['1. ', 'ol > li'], ['[] ', 'ul[data-type="taskList"]'], ['> ', 'blockquote']];
  for (const [marker, selector] of cases) {
    await page.keyboard.type(marker);
    await page.keyboard.type('x');
    await expect(editor(page).locator(selector).last(), marker).toContainText('x');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Enter');
  }
  await expect(editor(page)).not.toContainText('# ');
});

test('blocks move up and down from the handle menu with the keyboard', async ({ page }, info) => {
  test.skip(sizeOf(info) === 'phone', 'the phone moves blocks from its bottom bar');
  await openEditor(page);
  await write(page, 'First');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Second');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Third');
  const order = () => editor(page).locator('> p').allTextContents();
  expect(await order()).toEqual(['First', 'Second', 'Third']);

  const handle = page.getByRole('button', { name: 'Block options' });
  await handle.focus();
  await page.keyboard.press('Enter');
  const menu = page.getByRole('menu', { name: 'Block options' });
  await expect(menu.getByRole('menuitem')).toHaveText(['Delete', 'Duplicate', 'Turn into', 'Move up', 'Move down']);
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  expect(await order()).toEqual(['First', 'Third', 'Second']);

  await handle.focus();
  await page.keyboard.press('Enter');
  await menu.getByRole('menuitem', { name: 'Move up' }).click();
  expect(await order()).toEqual(['Third', 'First', 'Second']);

  await handle.focus();
  await page.keyboard.press('Enter');
  await menu.getByRole('menuitem', { name: 'Duplicate' }).click();
  expect(await order()).toEqual(['Third', 'Third', 'First', 'Second']);
  await handle.focus();
  await page.keyboard.press('Enter');
  await menu.getByRole('menuitem', { name: 'Delete' }).click();
  expect(await order()).toEqual(['Third', 'First', 'Second']);
});

test('the handle menu turns a block into another kind', async ({ page }, info) => {
  test.skip(sizeOf(info) === 'phone', 'the phone turns blocks from its bottom bar');
  await openEditor(page);
  await write(page, 'Dry ingredients first');
  await page.getByRole('button', { name: 'Block options' }).click();
  await page.getByRole('menuitem', { name: 'Turn into' }).click();
  await page.getByRole('menuitem', { name: 'Quote' }).click();
  await expect(editor(page).locator('blockquote')).toContainText('Dry ingredients first');
});

test('the selection bubble formats text', async ({ page }, info) => {
  test.skip(sizeOf(info) === 'phone', 'the phone has no selection bubble');
  await openEditor(page);
  await write(page, 'Bring the labelled box');
  await page.keyboard.press('Shift+Home');
  const bubble = page.getByRole('toolbar', { name: 'Format selected text' });
  await expect(bubble).toBeVisible();
  await expect(bubble.getByRole('button', { name: 'Turn into' })).toContainText('Text');
  for (const name of ['Bold', 'Italic', 'Underline', 'Strikethrough', 'Highlight', 'Link']) await expect(bubble.getByRole('button', { name })).toBeVisible();
  await bubble.getByRole('button', { name: 'Bold' }).click();
  await expect(bubble.getByRole('button', { name: 'Bold' })).toHaveAttribute('aria-pressed', 'true');
  await bubble.getByRole('button', { name: 'Italic' }).click();
  await bubble.getByRole('button', { name: 'Highlight' }).click();
  await expect(editor(page).locator('strong em mark, strong mark em, em strong mark, mark strong em, em mark strong, mark em strong').first()).toBeVisible();

  await bubble.getByRole('button', { name: 'Link' }).click();
  await page.getByRole('textbox', { name: 'Link address' }).fill('javascript:alert(1)');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('alert')).toContainText('web or email');
  await page.getByRole('textbox', { name: 'Link address' }).fill('example.com');
  await page.keyboard.press('Enter');
  await expect(editor(page).locator('a')).toHaveAttribute('href', 'https://example.com/');

  await page.keyboard.press('Shift+Home');
  await page.getByRole('toolbar', { name: 'Format selected text' }).getByRole('button', { name: 'Turn into' }).click();
  await page.getByRole('menuitem', { name: 'Heading 1' }).click();
  await expect(editor(page).locator('h1')).toContainText('Bring the labelled box');
});

test('a toggle folds and unfolds its blocks', async ({ page }) => {
  await openEditor(page);
  await editor(page).click();
  await page.keyboard.type('/toggle');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Why do dry ingredients go first?');
  await page.keyboard.press('Enter');
  await page.keyboard.type('They spread evenly.');
  const body = editor(page).locator('[data-nb-body]');
  await expect(body).toBeVisible();
  const button = editor(page).getByRole('button', { name: 'Collapse' });
  await expect(button).toHaveAttribute('aria-expanded', 'true');
  await button.click();
  await expect(body).toBeHidden();
  await editor(page).getByRole('button', { name: 'Expand' }).click();
  await expect(body).toBeVisible();
});

test('From Cueory shows an empty state', async ({ page }, info) => {
  test.skip(sizeOf(info) === 'phone', 'the phone opens it from its Add sheet');
  await openEditor(page);
  await editor(page).click();
  await page.keyboard.type('/');
  const menu = page.getByRole('menu', { name: 'Add a block' });
  await expect(menu.getByRole('menuitem')).toHaveCount(12);
  await menu.getByRole('menuitem', { name: 'From Cueory' }).click();
  await expect(page.getByRole('menu', { name: 'From Cueory' })).toContainText('Nothing saved yet');
});

test('pages: duplicate, move, delete to Trash and restore', async ({ page }, info) => {
  test.skip(sizeOf(info) === 'phone', 'the sidebar is covered on the phone layout below');
  await openEditor(page);
  await page.getByRole('textbox', { name: 'Page title' }).fill('Week 1 notes');
  await write(page, 'Bring the box');
  const side = page.getByRole('navigation', { name: 'Pages' });
  await page.getByRole('button', { name: 'Page menu' }).click();
  await page.getByRole('menuitem', { name: 'Duplicate' }).click();
  await ensureSidebarOpen(page);
  await expect(side.getByRole('button', { name: 'Week 1 notes copy', exact: true })).toHaveAttribute('aria-current', 'page');
  await expect(editor(page)).toContainText('Bring the box');
  await closeDrawer(page);
  await page.getByRole('button', { name: 'Page menu' }).click();
  await page.getByRole('menuitem', { name: 'Move to' }).click();
  await page.getByRole('menuitem', { name: 'Med-surg I' }).click();
  await expect(page.getByRole('navigation', { name: 'Breadcrumb' })).toContainText('Med-surg I');
  await closeDrawer(page);
  await page.getByRole('button', { name: 'Page menu' }).click();
  await page.getByRole('menuitem', { name: 'Delete' }).click();
  await ensureSidebarOpen(page);
  await expect(side.getByRole('button', { name: 'Week 1 notes copy', exact: true })).toHaveCount(0);
  await side.getByRole('button', { name: 'Trash' }).click();
  await page.getByRole('button', { name: 'Restore all' }).click();
  await ensureSidebarOpen(page);
  await side.getByRole('button', { name: 'Week 1 notes copy', exact: true }).click();
  await expect(editor(page)).toContainText('Bring the box');
  await ensureSidebarOpen(page);
  await side.getByRole('button', { name: 'Search' }).click();
  await page.getByRole('searchbox', { name: 'Search pages' }).fill('copy');
  await expect(side.getByRole('group', { name: 'Search results' }).getByRole('button')).toHaveCount(1);
});

test('Markdown export keeps its object URL live after the download starts', async ({ page }) => {
  await page.addInitScript(() => {
    const state = { created: [] as string[], revoked: [] as string[] };
    (window as Window & { __notebookBlobUrls?: typeof state }).__notebookBlobUrls = state;
    const create = URL.createObjectURL.bind(URL);
    const revoke = URL.revokeObjectURL.bind(URL);
    URL.createObjectURL = (blob) => {
      const url = create(blob);
      state.created.push(url);
      return url;
    };
    URL.revokeObjectURL = (url) => {
      state.revoked.push(url);
      revoke(url);
    };
  });
  await openEditor(page);
  await write(page, 'A note for export.');

  const downloadStarted = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Page menu' }).click();
  await page.getByRole('menuitem', { name: 'Export Markdown' }).click();
  const download = await downloadStarted;
  expect(download.suggestedFilename()).toMatch(/\.md$/);
  expect(await download.failure()).toBeNull();
  const urls = await page.evaluate(() => (window as Window & {
    __notebookBlobUrls?: { created: string[]; revoked: string[] };
  }).__notebookBlobUrls);
  expect(urls?.created).toHaveLength(1);
  expect(urls?.revoked).not.toContain(urls?.created[0]);
});

/** No accessibility violations, no sideways scroll, and every button in `box` is at least 44 by 44 px and on the screen. */
async function checkBox(page: Page, box: Locator) {
  const result = await new AxeBuilder({ page }).withTags(axeTags).analyze();
  expect(result.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`)).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  const bad = await box.locator('button').evaluateAll((all) => all.map((each) => {
    const r = each.getBoundingClientRect();
    const fits = r.left >= 0 && r.top >= 0 && r.right <= window.innerWidth && r.bottom <= window.innerHeight;
    return r.width >= 44 && r.height >= 44 && fits ? '' : `${each.getAttribute('aria-label') ?? each.textContent}: ${r.width} x ${r.height}`;
  }).filter(Boolean));
  expect(bad).toEqual([]);
}

test('import and export by keyboard: the pages drawer, a file it cannot read, a page added, and every menu gives focus back', async ({ page }, info) => {
  page.on('filechooser', () => undefined); // on from the start, so the first one is not missed
  await openEditor(page);
  const side = page.getByRole('navigation', { name: 'Pages', exact: true });
  const opener = page.getByRole('button', { name: sizeOf(info) === 'phone' ? 'Pages and search' : /^(Expand|Collapse) sidebar$/ });
  const button = (name: string) => side.getByRole('button', { name, exact: true });
  const isDrawer = sizeOf(info) !== 'desktop';
  const show = async () => {
    if (await side.isVisible()) return;
    await opener.focus();
    await page.keyboard.press('Enter');
    await expect(button('Search')).toBeFocused();
  };
  await show();
  if (isDrawer) {
    // The dimmed page behind the drawer is out of reach: Tab goes round inside it, and Escape gives focus back.
    await page.keyboard.press('Shift+Tab');
    await expect(button('Trash')).toBeFocused();
    await expect(page.locator('.nb-content')).toHaveAttribute('inert');
    await page.keyboard.press('Tab');
    await expect(button('Search')).toBeFocused();
    await side.getByText('Med-surg I', { exact: true }).click(); // plain text: nothing there takes focus itself
    await page.keyboard.press('Escape');
    await expect(side).toBeHidden();
    await expect(page.locator('.nb-content')).not.toHaveAttribute('inert');
    await expect(opener).toBeFocused();
    await show();
  }

  const choose = async (name: string, contents: string) => {
    await button('Import').focus();
    const chooser = page.waitForEvent('filechooser');
    await page.keyboard.press('Enter');
    await (await chooser).setFiles({ name, mimeType: 'text/plain', buffer: Buffer.from(contents) });
  };
  await choose('soup.json', '{');
  const error = side.getByRole('alert');
  await expect(error).toHaveText('This JSON file could not be read.');
  await expect(error).toBeInViewport({ ratio: 1 });
  await expect(button('Import')).toBeFocused();
  await expect(button('Import')).toHaveAccessibleDescription('This JSON file could not be read.');
  await expect(button('Import')).toHaveCSS('outline-style', 'solid');
  // The hidden file box is not a stop of its own: one press reaches the button above it.
  await page.keyboard.press('Shift+Tab');
  await expect(side.getByLabel('Import notebook file')).not.toBeFocused();
  await checkBox(page, side);

  await choose('soup.md', '# Soup\n\nStir it.');
  await expect(page.getByRole('textbox', { name: 'Page title' })).toHaveValue('Soup');
  await expect(page.locator('.nb-app > [role="status"]')).toHaveText('1 page added');
  await expect(isDrawer ? opener : button('Import')).toBeFocused();

  const exportFrom = async (menuButton: Locator, item: string, file: string) => {
    await menuButton.focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('menuitem', { name: 'Rename' })).toBeFocused();
    await checkBox(page, page.getByRole('menu'));
    await page.getByRole('menuitem', { name: item }).focus();
    const [download] = await Promise.all([page.waitForEvent('download'), page.keyboard.press('Enter')]);
    expect(download.suggestedFilename()).toBe(file);
    await expect(page.getByRole('menu')).toHaveCount(0);
    await expect(menuButton).toBeFocused();
  };
  await exportFrom(page.getByRole('button', { name: 'Page menu' }), 'Export JSON', 'soup.json');
  await show();
  await exportFrom(button('Page options for Soup'), 'Export Markdown', 'soup.md');
});

/** The pages list, opened from its button when it is a drawer, and driven by keyboard. */
async function pagesByKeyboard(page: Page, info: TestInfo) {
  await openEditor(page);
  const side = page.getByRole('navigation', { name: 'Pages', exact: true });
  const opener = page.getByRole('button', { name: sizeOf(info) === 'phone' ? 'Pages and search' : /^(Expand|Collapse) sidebar$/ });
  const button = (name: string) => side.getByRole('button', { name, exact: true });
  const options = (title: string) => button(`Page options for ${title}`);
  const show = async () => {
    if (await side.isVisible()) return;
    await opener.focus();
    await page.keyboard.press('Enter');
    await expect(side).toBeVisible();
  };
  const press = async (target: Locator) => {
    await target.focus();
    await page.keyboard.press('Enter');
  };
  const pick = async (from: Locator, ...items: string[]) => {
    await press(from);
    for (const item of items) await press(page.getByRole('menuitem', { name: item, exact: true }));
    await expect(page.getByRole('menu')).toHaveCount(0);
  };
  const add = async (...titles: string[]) => {
    for (const title of titles) {
      await show();
      await button('New page').click();
      await page.getByRole('textbox', { name: 'Page title' }).fill(title);
    }
    await show();
  };
  return { side, opener, button, options, show, press, pick, add, isDrawer: sizeOf(info) !== 'desktop' };
}

test('focus: moving or deleting a page, from its row or the header, never loses the keyboard\'s place', async ({ page }, info) => {
  const { button, options, show, pick, add } = await pagesByKeyboard(page, info);
  await add('Soup', 'Bread', 'Cake');

  // Move: focus follows the page, whether or not it is the open one, or goes to its notebook when that is folded.
  await pick(options('Soup'), 'Move to', 'Med-surg I');
  await expect(options('Soup')).toBeFocused();
  await pick(options('Cake'), 'Move to', 'Med-surg I');
  await expect(options('Cake')).toBeFocused();
  await button('Collapse Fundamentals').click();
  await pick(options('Soup'), 'Move to', 'Fundamentals');
  await expect(button('Expand Fundamentals')).toBeFocused();
  await page.keyboard.press('Enter');

  // Delete: the next row, then the one before when there is no next.
  await pick(options('Soup'), 'Delete');
  await expect(options('Bread')).toBeFocused();
  await pick(options('Cake'), 'Delete');
  await expect(options('Bread')).toBeFocused();

  // The header's own menu keeps its button through both.
  await page.keyboard.press('Escape');
  if (sizeOf(info) !== 'desktop') await expect(button('Search')).toBeHidden();
  const pageMenu = page.getByRole('button', { name: 'Page menu' });
  await pick(pageMenu, 'Move to', 'Med-surg I');
  await expect(pageMenu).toBeFocused();
  await pick(pageMenu, 'Delete');
  await expect(pageMenu).toBeFocused();

  // With one page left, deleting it leaves no old row: New page. (A new empty page takes its place.)
  await show();
  await pick(options('Bread'), 'Delete');
  await expect(button('New page')).toBeFocused();
});

test('focus: Escape in Search goes back to the Search button, and a second Escape closes the drawer', async ({ page }, info) => {
  const { side, opener, button, show, press, add, isDrawer } = await pagesByKeyboard(page, info);
  await add('Bread');
  await press(button('Search'));
  await expect(side.getByRole('searchbox', { name: 'Search pages' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(button('Search')).toBeFocused();
  if (isDrawer) {
    await page.keyboard.press('Escape');
    await expect(side).toBeHidden();
    await expect(opener).toBeFocused();
    await show();
  }
  // Opening a result closes the search too.
  await press(button('Search'));
  await page.keyboard.type('Bread');
  await press(side.getByRole('group', { name: 'Search results' }).getByRole('button', { name: 'Bread' }));
  await expect(isDrawer ? opener : button('Search')).toBeFocused();
});

test('focus: the Trash confirmation still hears Escape and Tab after a click on its text, and Delete and Restore keep focus', async ({ page }, info) => {
  const { button, options, press, pick, add } = await pagesByKeyboard(page, info);
  await add('Soup', 'Cake');
  await pick(options('Soup'), 'Delete');
  await pick(options('Cake'), 'Delete');
  await press(button('Trash'));
  const del = page.getByRole('button', { name: /^Delete/ });
  await page.getByRole('checkbox', { name: 'Select Cake' }).focus();
  await page.keyboard.press('Space');
  await del.focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Delete 1 page forever?' });
  await checkBox(page, dialog);
  await dialog.getByText('Delete 1 page forever?').click();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(del).toBeFocused();
  await page.keyboard.press('Enter');
  await dialog.getByText('Delete 1 page forever?').click();
  await page.keyboard.press('Shift+Tab');
  await expect(dialog.getByRole('button', { name: 'Delete' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('checkbox', { name: 'Select Cake' })).toHaveCount(0);
  await expect(del).toBeFocused();
  await page.getByRole('button', { name: 'Restore all' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByText('Trash is empty')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Trash' })).toBeFocused();
});

/**
 * With the dialog called `title` open and focus lost by a click on its title: the break note (a stand-in for the real one, which waits half an
 * hour) and the break ideas it opens keep their own keys, and one Escape closes one thing.
 */
async function expectNoteKeepsItsKeys(page: Page, title: string) {
  const dialog = page.getByRole('dialog', { name: title });
  await page.evaluate(() => {
    const note = document.createElement('div');
    note.dataset.gloveNote = '';
    note.innerHTML = '<a href="/breaks">note link</a><button type="button">note close</button>';
    const ideas = document.createElement('dialog');
    ideas.id = 'ideas';
    ideas.innerHTML = '<button type="button">ideas close</button><button type="button">ideas next</button>';
    document.body.append(note, ideas);
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && !event.defaultPrevented && !document.querySelector('dialog[open]')) note.remove();
    });
  });
  const noteClose = page.getByRole('button', { name: 'note close' });
  await noteClose.focus();
  await page.keyboard.press('Shift+Tab');
  await expect(page.getByRole('link', { name: 'note link' })).toBeFocused();
  await dialog.getByText(title).click();
  await page.evaluate(() => (document.querySelector('#ideas') as HTMLDialogElement).showModal());
  await expect(page.getByRole('button', { name: 'ideas close' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'ideas next' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.locator('#ideas')).not.toHaveAttribute('open');
  await expect(dialog).toBeVisible();
  await dialog.getByText(title).click();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(noteClose).toBeVisible();
}

test('focus: the Trash confirmation leaves the keys of a break note on top of it alone', async ({ page }, info) => {
  const { button, options, press, pick, add } = await pagesByKeyboard(page, info);
  await add('Soup');
  await pick(options('Soup'), 'Delete');
  await press(button('Trash'));
  await page.getByRole('checkbox', { name: 'Select Soup' }).check();
  await page.getByRole('button', { name: /^Delete/ }).click();
  await expectNoteKeepsItsKeys(page, 'Delete 1 page forever?');
});

test('search focus does not return from the editor after the sidebar rerenders', async ({ page }, info) => {
  test.skip(sizeOf(info) === 'phone', 'the simultaneous sidebar and editor need a docked layout');
  // The portrait tablet uses a drawer that intentionally blocks editor clicks.
  // Rotate the tablet so both controls are usable, without forcing clicks through the scrim.
  if (sizeOf(info) === 'tablet') await page.setViewportSize({ width: 1180, height: 820 });
  await openEditor(page);
  await expect(page.locator('.nb-app')).toHaveAttribute('data-docked', '');
  const side = page.getByRole('navigation', { name: 'Pages' });
  await side.getByRole('button', { name: 'Search' }).click();
  const search = page.getByRole('searchbox', { name: 'Search pages' });
  await expect(search).toBeFocused();
  await search.fill('focusproof');
  const results = side.getByRole('group', { name: 'Search results' });
  await expect(results.getByRole('status')).toHaveText('No pages found');
  await editor(page).click();
  await page.keyboard.type('focusproof');
  // The match appears only after the debounced document update reaches the sidebar.
  await expect(results.getByRole('button')).toHaveCount(1);
  await expect(editor(page)).toBeFocused();
  await page.keyboard.type('z');
  await expect(editor(page)).toContainText('focusproofz');
  await expect(search).toHaveValue('focusproof');
});


test('a page inside a page: one level only', async ({ page }, info) => {
  test.skip(sizeOf(info) === 'phone', 'covered with the desktop sidebar');
  await openEditor(page);
  const side = await ensureSidebarOpen(page);
  await side.getByRole('button', { name: 'Untitled', exact: true }).hover();
  await side.getByRole('button', { name: /Page options for Untitled/ }).click();
  await page.getByRole('menuitem', { name: 'Add page inside' }).click();
  await expect(page.getByRole('navigation', { name: 'Breadcrumb' }).getByRole('listitem')).toHaveCount(3);
  await ensureSidebarOpen(page);
  await side.getByRole('button', { name: /Page options for Untitled/ }).last().click();
  await expect(page.getByRole('menuitem', { name: 'Add page inside' })).toHaveCount(0);
});

test('sidebar: + and - fold notebooks and pages with kept state for the session', async ({ page }, info) => {
  test.skip(sizeOf(info) === 'phone', 'covered with the desktop sidebar');
  await openEditor(page);
  const side = await ensureSidebarOpen(page);
  await side.getByRole('button', { name: 'Untitled', exact: true }).hover();
  await side.getByRole('button', { name: /Page options for Untitled/ }).click();
  await page.getByRole('menuitem', { name: 'Add page inside' }).click();
  await ensureSidebarOpen(page);
  const pageFold = side.getByRole('button', { name: 'Collapse Untitled' });
  await expect(pageFold).toHaveAttribute('aria-expanded', 'true');
  await expect(side.getByRole('button', { name: 'Untitled', exact: true })).toHaveCount(2);
  await pageFold.focus();
  await page.keyboard.press('Enter');
  await expect(side.getByRole('button', { name: 'Expand Untitled' })).toHaveAttribute('aria-expanded', 'false');
  await expect(side.getByRole('button', { name: 'Untitled', exact: true })).toHaveCount(1);
  const section = side.getByRole('button', { name: 'Collapse Fundamentals' });
  await section.click();
  await expect(side.getByRole('button', { name: 'Expand Fundamentals' })).toHaveAttribute('aria-expanded', 'false');
  await expect(side.getByRole('button', { name: 'Untitled', exact: true })).toHaveCount(0);
  await side.getByRole('button', { name: 'Expand Fundamentals' }).click();
  await expect(side.getByRole('button', { name: 'Untitled', exact: true })).toHaveCount(1);
  expect(await page.evaluate(() => JSON.stringify({ ...window.localStorage, ...window.sessionStorage }).includes('course:'))).toBe(false);
});

test('sidebar: a folded notebook stays folded while the open page is edited', async ({ page }, info) => {
  test.skip(sizeOf(info) !== 'desktop', 'only the desktop sidebar stays open beside the editor');
  await openEditor(page);
  const side = await ensureSidebarOpen(page);
  await side.getByRole('button', { name: 'Collapse Fundamentals' }).click();
  await write(page, 'Typing keeps the fold');
  await page.getByRole('textbox', { name: 'Page title' }).fill('Renamed page');
  await page.waitForTimeout(600);
  await ensureSidebarOpen(page);
  await expect(side.getByRole('button', { name: 'Expand Fundamentals' })).toHaveAttribute('aria-expanded', 'false');
  await side.getByRole('button', { name: 'Expand Fundamentals' }).click();
  await expect(side.getByRole('button', { name: 'Renamed page', exact: true })).toHaveCount(1);
});

test('phone: the bottom bar adds, turns, moves and undoes', async ({ page }, info) => {
  test.skip(sizeOf(info) !== 'phone', 'the bottom bar is the phone layout');
  await openEditor(page);
  await write(page, 'Mixing');
  const bar = page.getByRole('toolbar', { name: 'Block tools' });
  await expect(bar.getByRole('button')).toHaveText(['Add', 'Turn into', 'Move', 'Undo']);

  await bar.getByRole('button', { name: 'Add' }).click();
  const sheet = page.getByRole('dialog', { name: 'Add a block' });
  await expect(sheet.getByRole('button')).toHaveText(['Text', 'H1Heading 1', 'H2Heading 2', 'H3Heading 3', 'Bulleted list', 'Numbered list', 'To-do', 'Toggle', 'Quote', 'Divider', 'Picture', 'From Cueory']);
  await sheet.getByRole('button', { name: 'Bulleted list' }).click();
  await expect(sheet).toHaveCount(0);
  await page.keyboard.type('Dry first');
  await expect(editor(page).locator('ul')).toContainText('Dry first');

  await bar.getByRole('button', { name: 'Turn into' }).click();
  await page.getByRole('dialog', { name: 'Turn into' }).getByRole('button', { name: 'Heading 2' }).click();
  await expect(editor(page).locator('h2')).toContainText('Dry first');

  await bar.getByRole('button', { name: 'Move' }).click();
  await page.getByRole('dialog', { name: 'Move' }).getByRole('button', { name: 'Move up' }).click();
  await expect(editor(page).locator('> *').first()).toHaveJSProperty('tagName', 'H2');

  await bar.getByRole('button', { name: 'Undo' }).click();
  await expect(editor(page).locator('> *').first()).toHaveJSProperty('tagName', 'P');

  await bar.getByRole('button', { name: 'Add' }).click();
  await page.getByRole('dialog', { name: 'Add a block' }).getByRole('button', { name: 'From Cueory' }).click();
  await expect(page.getByRole('dialog', { name: 'From Cueory' })).toContainText('Nothing saved yet');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('phone: pages and search open as a drawer', async ({ page }, info) => {
  test.skip(sizeOf(info) !== 'phone', 'the drawer is the phone layout');
  await openEditor(page);
  await page.getByRole('button', { name: 'Pages and search' }).click();
  const side = page.getByRole('navigation', { name: 'Pages' });
  await expect(side).toBeVisible();
  await side.getByRole('button', { name: 'New page' }).click();
  await expect(side).toBeHidden();
  await expect(page.getByRole('textbox', { name: 'Page title' })).toBeFocused();
});

test('a page with every block has no accessibility violations and no sideways scroll', async ({ page }, info) => {
  test.setTimeout(60_000);
  await openEditor(page);
  await page.getByRole('textbox', { name: 'Page title' }).fill('Week 1 notes');
  await editor(page).click();
  const lines = ['## Mixing', 'Bring the labelled box on Tuesday.', '[] Bring the labelled box', '- Dry ingredients first', '1. Combine the dry mix', '> A tidy bench makes each step easier.', '---'];
  for (const line of lines) {
    await page.keyboard.type(line);
    await page.keyboard.press('Enter');
    if (line.startsWith('[]') || line.startsWith('- ') || line.startsWith('1.')) await page.keyboard.press('Enter');
  }
  await page.keyboard.type('/toggle');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Why do dry ingredients go first?');
  await expect(editor(page).locator('h2, ul, ol, blockquote, hr, [data-nb-toggle]')).toHaveCount(7);
  await page.waitForTimeout(300);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow, `scrolls sideways at ${sizeOf(info)}`).toBeLessThanOrEqual(0);
  const result = await new AxeBuilder({ page }).withTags(axeTags).analyze();
  expect(result.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`)).toEqual([]);
});

test('the pages are in the page title and nothing is stored in the browser', async ({ page }) => {
  await openEditor(page);
  await write(page, 'Private words');
  await page.waitForTimeout(500);
  const stored = await page.evaluate(() => JSON.stringify({ local: { ...localStorage }, session: { ...sessionStorage } }));
  expect(stored).not.toContain('Private words');
});

test('Trash: select pages, restore selected, delete forever after confirming', async ({ page }, info) => {
  test.skip(sizeOf(info) === 'phone', 'the sidebar is covered on the phone layout');
  await openEditor(page);
  const side = page.getByRole('navigation', { name: 'Pages' });
  for (const title of ['Alpha', 'Beta', 'Gamma']) {
    await ensureSidebarOpen(page);
    await side.getByRole('button', { name: 'New page' }).click();
    await page.getByRole('textbox', { name: 'Page title' }).fill(title);
    await closeDrawer(page);
    await page.getByRole('button', { name: 'Page menu' }).click();
    await page.getByRole('menuitem', { name: 'Delete' }).click();
  }
  await ensureSidebarOpen(page);
  await side.getByRole('button', { name: 'Trash' }).click();
  const restore = page.getByRole('button', { name: /^Restore/ });
  const del = page.getByRole('button', { name: /^Delete/ });
  await expect(restore).toHaveText('Restore all');
  await expect(del).toHaveText('Delete all');
  await expect(page.getByRole('button', { name: 'Restore', exact: false })).toHaveCount(1);
  const all = page.getByRole('checkbox', { name: 'Select all' });
  await page.getByRole('checkbox', { name: 'Select Alpha' }).focus();
  await page.keyboard.press('Space');
  await expect(page.getByRole('checkbox', { name: 'Select Alpha' })).toBeChecked();
  await expect(all).toBeChecked({ indeterminate: true });
  await expect(restore).toHaveText('Restore 1');
  await expect(del).toHaveText('Delete 1');
  await page.locator('.nb-trash-label', { hasText: 'Beta' }).click();
  await expect(restore).toHaveText('Restore 2');
  await all.click();
  await expect(all).toBeChecked();
  await expect(del).toHaveText('Delete 3');
  await all.click();
  await expect(restore).toHaveText('Restore all');
  await page.getByRole('checkbox', { name: 'Select Alpha' }).click();
  await restore.click();
  await expect(page.getByRole('checkbox', { name: 'Select Alpha' })).toHaveCount(0);
  await expect(page.getByRole('checkbox', { name: 'Select Beta' })).toHaveCount(1);
  await page.getByRole('checkbox', { name: 'Select Beta' }).click();
  await del.click();
  const dialog = page.getByRole('dialog', { name: 'Delete 1 page forever?' });
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole('checkbox', { name: 'Select Beta' })).toHaveCount(1);
  await del.click();
  await dialog.getByRole('button', { name: 'Delete' }).click();
  await expect(page.getByRole('checkbox', { name: 'Select Beta' })).toHaveCount(0);
  await expect(page.getByRole('checkbox', { name: 'Select Gamma' })).toHaveCount(1);
  await del.click();
  await page.getByRole('dialog', { name: 'Delete 1 page forever?' }).getByRole('button', { name: 'Delete' }).click();
  await expect(page.getByText('Trash is empty')).toBeVisible();
  await expect(restore).toBeDisabled();
  await expect(del).toBeDisabled();
});

/** A picture made in the page: a smooth gradient (shrinks well) or random noise (does not), as a file buffer. */
async function makePicture(page: Page, kind: 'gradient' | 'noise' | 'small', type: 'image/png' | 'image/jpeg'): Promise<Buffer> {
  const base64 = await page.evaluate(async ({ kind, type }) => {
    const size = kind === 'small' ? { width: 40, height: 30 } : kind === 'gradient' ? { width: 3200, height: 2400 } : { width: 1100, height: 1100 };
    const canvas = document.createElement('canvas');
    canvas.width = size.width;
    canvas.height = size.height;
    const context = canvas.getContext('2d')!;
    if (kind === 'noise') {
      const image = context.createImageData(size.width, size.height);
      for (let index = 0; index < image.data.length; index++) image.data[index] = index % 4 === 3 ? 255 : Math.floor(Math.random() * 256);
      context.putImageData(image, 0, 0);
    } else {
      const fill = context.createLinearGradient(0, 0, size.width, size.height);
      fill.addColorStop(0, 'rgb(20, 40, 80)');
      fill.addColorStop(1, 'rgb(220, 200, 160)');
      context.fillStyle = fill;
      context.fillRect(0, 0, size.width, size.height);
    }
    const blob = await new Promise<Blob>((resolve) => canvas.toBlob((made) => resolve(made!), type, 0.95));
    const bytes = new Uint8Array(await blob.arrayBuffer());
    let text = '';
    for (const byte of bytes) text += String.fromCharCode(byte);
    return btoa(text);
  }, { kind, type });
  return Buffer.from(base64, 'base64');
}

test('pictures: a big one is made smaller, one too large for a page is refused, a small one goes in as it is', async ({ page }) => {
  await openEditor(page);
  const input = page.locator('input.nb-file');
  const pictures = editor(page).locator('img');

  const small = await makePicture(page, 'small', 'image/png');
  await input.setInputFiles({ name: 'small-dot.png', mimeType: 'image/png', buffer: small });
  await expect(pictures).toHaveCount(1);
  expect(await pictures.first().getAttribute('src')).toBe(`data:image/png;base64,${small.toString('base64')}`);

  const gradient = await makePicture(page, 'gradient', 'image/jpeg');
  expect(gradient.length).toBeLessThan(5 * 1024 * 1024);
  await input.setInputFiles({ name: 'big-gradient.jpg', mimeType: 'image/jpeg', buffer: gradient });
  await expect(pictures).toHaveCount(2);
  const shrunk = await pictures.nth(1).evaluate(async (image: HTMLImageElement) => {
    await image.decode();
    return { width: image.naturalWidth, height: image.naturalHeight, length: image.src.length };
  });
  expect(Math.max(shrunk.width, shrunk.height)).toBe(1600);
  expect(shrunk.length).toBeLessThan(1_048_576);

  const noise = await makePicture(page, 'noise', 'image/jpeg');
  expect(noise.length).toBeLessThan(5 * 1024 * 1024);
  await input.setInputFiles({ name: 'noise.jpg', mimeType: 'image/jpeg', buffer: noise });
  await expect(page.getByRole('alert')).toHaveText('This picture is too large for one page. Try a smaller picture.');
  await expect(pictures).toHaveCount(2);
});

test('Escape closes one thing at a time when a break note is on top of the Trash window', async ({ page }, info) => {
  test.skip(sizeOf(info) === 'phone', 'the sidebar is covered on the phone layout');
  await openEditor(page);
  const side = await ensureSidebarOpen(page);
  await side.getByRole('button', { name: 'New page' }).click();
  await page.getByRole('textbox', { name: 'Page title' }).fill('Alpha');
  await closeDrawer(page);
  await page.getByRole('button', { name: 'Page menu' }).click();
  await page.getByRole('menuitem', { name: 'Delete' }).click();
  await ensureSidebarOpen(page);
  await side.getByRole('button', { name: 'Trash' }).click();
  await page.getByRole('button', { name: /^Delete/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Delete 1 page forever?' });
  await expect(dialog).toBeVisible();

  // A stand-in for the break note, which listens for Escape the way src/scripts/glovenote.ts does.
  await page.evaluate(() => {
    const note = document.createElement('div');
    note.dataset.gloveNote = '';
    note.innerHTML = '<button type="button">break note</button>';
    document.body.append(note);
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && !event.defaultPrevented) note.remove();
    });
  });
  const note = page.getByRole('button', { name: 'break note' });

  // From inside the window, Escape closes the window and leaves the note.
  await dialog.getByRole('button').first().focus();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(note).toHaveCount(1);

  // From inside the note, Escape closes the note and leaves the window.
  await page.getByRole('button', { name: /^Delete/ }).click();
  await expect(dialog).toBeVisible();
  await note.focus();
  await page.keyboard.press('Escape');
  await expect(note).toHaveCount(0);
  await expect(dialog).toBeVisible();
});

test('phone: page menu Delete is not covered by the editor toolbar on a short note at 390 px and 320 px', async ({ page }, info) => {
  test.skip(sizeOf(info) !== 'phone', 'the bottom editor toolbar is the phone layout');
  for (const viewport of [
    { width: 390, height: 844 },
    { width: 320, height: 568 },
  ]) {
    await page.setViewportSize(viewport);
    await openEditor(page);
    await page.getByRole('textbox', { name: 'Page title' }).fill('Short note');
    await page.getByRole('button', { name: 'Page menu' }).click();
    const del = page.getByRole('menuitem', { name: 'Delete' });
    await expect(del).toBeVisible();
    const hit = await del.evaluate((el) => {
      const rect = el.getBoundingClientRect();
      const top = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
      return Boolean(top && (top === el || el.contains(top)));
    });
    expect(hit, `Delete menu item should be clickable above the editor toolbar at ${viewport.width}px`).toBe(true);
    await del.click({ timeout: 3000 });
    await expect(page.getByRole('menu', { name: 'Page menu' })).toHaveCount(0);
    await expect(page.getByRole('textbox', { name: 'Page title' })).not.toHaveValue('Short note');
  }
});
