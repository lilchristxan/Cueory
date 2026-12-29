import AxeBuilder from '@axe-core/playwright';
import { recordCspEvents, withoutWebkitSelectReports } from './csp-allow';
import { expect, test, type Page } from '@playwright/test';
import { isDesktopOfEachEngine } from './projects';
import { openLabPanels } from './anatomy-lab-panels';

const axeTags = ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'];

/**
 * The anatomy lab's preset views, keys panel, "name it" practice, worksheet, download notes and lesson links, against
 * the test fixture (?fixture): five shapes made in code, named "fixture cube A" and so on, so nothing here depends on
 * real anatomy. Every action is done with buttons or keys; nothing is dragged.
 */

const URL = '/preview/anatomy-lab?fixture';
const NAMES = ['fixture cube A', 'fixture cube B', 'fixture block C', 'fixture point D', 'fixture slab E'];
const FIXTURE_CREDIT = 'Test shapes made in code for automated tests: not anatomy, not from BodyParts3D';

async function watchErrors(page: Page): Promise<string[]> {
  const errors: string[] = [];
  // The structured violations decide the WebKit select exception (csp-allow.ts); console text alone never does.
  await recordCspEvents(page);
  page.on('console', (msg) => {
    if (msg.type() === 'error' && /content security policy|refused to/i.test(msg.text())) errors.push(msg.text());
  });
  page.on('pageerror', (err) => errors.push(String(err)));
  return errors;
}

async function openLab(page: Page, url = URL) {
  await page.goto(url);
  await openLabPanels(page);
  await expect(page.locator('canvas')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole('button', { name: 'reset view' })).toBeEnabled({ timeout: 20_000 });
}

const list = (page: Page) => page.getByRole('region', { name: 'structures' });
// The "name it" block in the "more" drawer (start and stop), and the question that runs on the stage.
const recall = (page: Page) => page.getByRole('region', { name: 'Name it', exact: true });
const question = (page: Page) => page.getByRole('region', { name: 'Name it question', exact: true });
const remote = (page: Page) => page.getByTestId('anatomy-remote');

/** Starts "name it" from the drawer; the drawer folds away and the question shows under the model. */
async function startNameIt(page: Page) {
  await page.getByRole('button', { name: 'Learn', exact: true }).click();
  await expect(question(page)).toBeVisible();
}

/** The remote starts folded to its circle on a phone: open it the way a student would. */
async function openRemote(page: Page) {
  const fold = remote(page).getByTestId('anatomy-remote-min');
  if ((await fold.getAttribute('aria-expanded')) === 'false') await fold.click();
  await expect(remote(page).getByTestId('anatomy-spin')).toBeVisible();
}
const sheet = (page: Page) => page.getByRole('region', { name: /^Worksheet: / });
const overlay = (page: Page) => page.getByTestId('anatomy-labels');

/** Where every label sits on screen, by name: it changes when the camera really moves. */
async function labelSpots(page: Page): Promise<Record<string, string>> {
  // Measured from the 3D view's own corner, so scrolling the page changes nothing.
  // Read in one step from the overlay itself: the labels are redrawn while the camera moves, so a label found a
  // moment earlier may already be gone from the page.
  return overlay(page).evaluateAll((overlays) =>
    Object.fromEntries(overlays.flatMap((frameEl) => {
      const frame = frameEl.getBoundingClientRect();
      return [...frameEl.querySelectorAll(':scope > span')].map((span) => {
        const box = span.getBoundingClientRect();
        return [span.textContent ?? '', `${Math.round(box.x - frame.x)},${Math.round(box.y - frame.y)}`];
      });
    })),
  );
}

// Empty overlays are not evidence that a camera moved. Capture the very sample that passed the poll.
async function movedLabelSpots(page: Page, previous: Record<string, string> = {}): Promise<Record<string, string>> {
  let observed = previous;
  await expect.poll(async () => {
    const sample = await labelSpots(page);
    observed = Object.keys(sample).length > 0 ? sample : previous;
    return observed;
  }).not.toEqual(previous);
  return observed;
}

async function noSidewaysScroll(page: Page) {
  const width = page.viewportSize()!.width;
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
}

test.describe('anatomy lab: preset views and keys', () => {
  test('each preset view is a button that moves the camera and says so, and reset brings the start back', async ({ page }) => {
    await openLab(page);
    await page.getByRole('button', { name: 'labels' }).click();
    await expect(overlay(page).locator(':scope > span').first()).toBeVisible();
    const start = await movedLabelSpots(page);

    const presets = page.getByRole('group', { name: 'Preset views' });
    // The orientation panel's three views carry Christian's words, shown under each picture: nothing says front,
    // back or side. The top view is in the "more" drawer's views list.
    for (const name of ['anterior view', 'posterior view', 'lateral view']) {
      const button = presets.getByRole('button', { name, exact: true });
      await expect(button).toBeEnabled();
      const box = (await button.boundingBox())!;
      expect(box.height).toBeGreaterThanOrEqual(44);
    }
    await expect(presets).toContainText('anterior');
    await expect(presets).toContainText('posterior');
    await expect(presets).toContainText('lateral');
    const anterior = presets.getByRole('button', { name: 'anterior view', exact: true });
    await expect(anterior).toHaveAttribute('aria-pressed', 'true');

    await presets.getByRole('button', { name: 'posterior view', exact: true }).click();
    await expect(page.locator('p[aria-live="polite"].sr-only').filter({ hasText: 'posterior view' })).toHaveCount(1);
    await expect(presets.getByRole('button', { name: 'posterior view', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await expect(anterior).toHaveAttribute('aria-pressed', 'false');
    const back = await movedLabelSpots(page, start);

    await page.getByTestId('anatomy-tools').getByRole('button', { name: 'top', exact: true }).click();
    await movedLabelSpots(page, back);

    await page.getByRole('button', { name: 'reset view' }).click();
    await expect.poll(() => labelSpots(page)).toEqual(start);
    await noSidewaysScroll(page);
  });

  test('number keys on the 3D view do the same as the buttons, and other keys are left alone', async ({ page }, info) => {
    test.skip(!isDesktopOfEachEngine(info), 'a hardware keyboard: once per engine');
    await openLab(page);
    await page.getByRole('button', { name: 'labels' }).click();
    await expect(overlay(page).locator(':scope > span').first()).toBeVisible();
    const start = await movedLabelSpots(page);

    const canvas = page.locator('canvas');
    await canvas.focus();
    await page.keyboard.press('3');
    await expect(page.locator('p[aria-live="polite"].sr-only').filter({ hasText: 'lateral view' })).toHaveCount(1);
    await movedLabelSpots(page, start);
    await page.keyboard.press('0');
    await expect.poll(() => labelSpots(page)).toEqual(start);
    await page.keyboard.press('ArrowLeft');
    await movedLabelSpots(page, start);
    await page.keyboard.press('Home');
    await expect.poll(() => labelSpots(page)).toEqual(start);

    // A browser shortcut (Ctrl+1) and an unmapped key are not swallowed.
    const swallowed = await canvas.evaluate((el) => {
      const fire = (init: KeyboardEventInit) => {
        const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init });
        el.dispatchEvent(event);
        return event.defaultPrevented;
      };
      return [fire({ key: '1', ctrlKey: true }), fire({ key: '1', metaKey: true }), fire({ key: '7' }), fire({ key: 'Tab' })];
    });
    expect(swallowed).toEqual([false, false, false, false]);
    expect(await labelSpots(page)).toEqual(start);
  });

  test('settings lists the keyboard map, the "?" key opens it there, and Escape closes it and gives focus back', async ({ page }) => {
    await openLab(page);
    const gear = page.getByRole('button', { name: 'Settings', exact: true });
    await expect(page.getByRole('button', { name: 'Keys', exact: true })).toHaveCount(0);
    // The test's setup opened settings; close it so the "?" key does the opening.
    if ((await gear.getAttribute('aria-expanded')) === 'true') await gear.click();
    await expect(gear).toHaveAttribute('aria-expanded', 'false');
    await page.locator('canvas').focus();
    await page.keyboard.press('?');
    await expect(gear).toHaveAttribute('aria-expanded', 'true');
    const panel = page.getByRole('region', { name: 'Keys for the 3D view' });
    await expect(panel).toBeVisible();
    for (const line of ['Turn the model left or right', 'Zoom in or out', 'anterior view', 'top view', 'Reset the view']) {
      await expect(panel.getByText(line, { exact: true })).toBeVisible();
    }
    await noSidewaysScroll(page);
    expect((await new AxeBuilder({ page }).withTags(axeTags).analyze()).violations).toEqual([]);

    await page.getByTestId('anatomy-more-close').focus();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('anatomy-more')).toBeHidden();
    await expect(gear).toBeFocused();
    await expect(gear).toHaveAttribute('aria-expanded', 'false');
  });


  test('with reduced motion on, preset views still land at once', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await openLab(page);
    await page.getByRole('button', { name: 'labels' }).click();
    await expect(overlay(page).locator(':scope > span').first()).toBeVisible();
    const start = await movedLabelSpots(page);
    await page.getByRole('button', { name: 'lateral view', exact: true }).click();
    let landed = await movedLabelSpots(page, start);
    // Labels are laid out a moment after the camera lands (the "behind" check runs on the next frames). Once two
    // readings agree, nothing keeps drifting afterwards: the view stays where the button put it.
    await expect.poll(async () => {
      const before = landed;
      await page.waitForTimeout(150);
      landed = await labelSpots(page);
      return Object.keys(landed).length > 0 && JSON.stringify(landed) === JSON.stringify(before);
    }).toBe(true);
    await page.waitForTimeout(600);
    expect(await labelSpots(page)).toEqual(landed);
    // Turning the setting off and on while the lab is open is harmless.
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.getByRole('button', { name: 'reset view' }).click();
    await expect.poll(() => labelSpots(page)).toEqual(start);
  });
});

test.describe('anatomy lab: name it', () => {
  test('pick a name: four choices, wrong and right are said in words and marked with a symbol, and there is no score', async ({ page }) => {
    const errors = await watchErrors(page);
    await openLab(page);
    await startNameIt(page);
    await expect(question(page).getByText('Which structure is highlighted?', { exact: false })).toBeAttached();
    await question(page).getByRole('button', { name: 'Four choices' }).click();

    // Everything else is put away: the list, the labels, the name card, the panels and the "more" drawer.
    await expect(page.getByTestId('anatomy-rail')).toBeHidden();
    await expect(page.getByTestId('anatomy-inspector')).toBeHidden();
    await expect(page.getByTestId('anatomy-more')).toBeHidden();
    await expect(page.getByRole('button', { name: 'Settings', exact: true })).toHaveCount(0);
    await expect(list(page).getByRole('button', { name: NAMES[0]!, exact: true })).toHaveCount(0);
    await expect(overlay(page)).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Labels', exact: true })).toHaveCount(0);
    await expect(page.locator('#anatomy-name-card')).toHaveCount(0);

    const choices = question(page).getByRole('group', { name: 'pick its name' }).getByRole('button');
    await expect(choices).toHaveCount(4);
    const offered = await choices.allTextContents();
    expect(new Set(offered).size).toBe(4);
    for (const name of offered) expect(NAMES).toContain(name);
    for (const box of await choices.evaluateAll((els) => els.map((el) => el.getBoundingClientRect().height))) {
      expect(box).toBeGreaterThanOrEqual(44);
    }

    // Find the answer with "show me" on a first question, then answer the next one.
    await question(page).getByRole('button', { name: 'show me' }).click();
    await expect(question(page).locator('[data-feedback="shown"]')).toContainText('It is: fixture');
    await expect(choices.filter({ hasText: '✓' })).toHaveCount(1);
    for (const choice of await choices.all()) await expect(choice).toBeDisabled();

    await question(page).getByRole('button', { name: 'Next', exact: true }).click();
    await expect(question(page).locator('[data-feedback]')).toHaveCount(0);
    await expect(question(page).getByTestId('anatomy-nameit-count')).toHaveText('Name it · 2 / 5');
    const second = await choices.allTextContents();
    // Pick names until the lab says "right": every earlier pick is called wrong, by name.
    let wrongSeen = 0;
    for (const name of second) {
      await choices.filter({ hasText: name }).click();
      await expect(question(page).locator('[data-feedback]')).toContainText(name);
      if (await question(page).locator('[data-feedback="right"]').count()) {
        await expect(question(page).locator('[data-feedback="right"]')).toContainText(`✓ right: ${name}.`);
        break;
      }
      wrongSeen++;
      await expect(question(page).locator('[data-feedback="wrong"]')).toContainText(`✗ Not this one: You picked ${name}.`);
      await expect(question(page).locator('[data-feedback="wrong"]')).toContainText('Try again, or choose show me.');
      await expect(choices.filter({ hasText: name })).toContainText('(not this one)');
    }
    expect(wrongSeen).toBeLessThan(4);
    await expect(question(page).locator('[data-feedback="right"]')).toBeVisible();
    await expect(question(page).getByText(/^Score:/)).toHaveCount(0);
    await expect(question(page).getByText(/\d+ (of|out of) \d+/)).toHaveCount(0);

    await noSidewaysScroll(page);
    expect((await new AxeBuilder({ page }).withTags(axeTags).analyze()).violations).toEqual([]);
    // WebKit's native <select> report is set aside, narrowly (csp-allow.ts, #862).
    expect(await withoutWebkitSelectReports(page, errors)).toEqual([]);
  });

  test('type it: the letters fill a line of blanks as you type, a wrong answer is echoed, any capitals are right', async ({ page }) => {
    await openLab(page);
    await startNameIt(page);
    const input = question(page).getByLabel('Type its name');
    const letters = question(page).getByTestId('anatomy-nameit-letters');
    const check = question(page).getByRole('button', { name: 'check' });
    await expect(question(page).getByRole('button', { name: 'Type it' })).toHaveAttribute('aria-pressed', 'true');
    await expect(check).toBeDisabled();
    // One blank per letter, the spaces as gaps; every blank starts empty.
    const blanks = letters.locator('.lab-slot');
    await expect(blanks.first()).toHaveText('');
    expect(await letters.locator('.lab-slot-word').count()).toBe(3);
    // The letters are large, and the line shows keyboard focus.
    expect(await blanks.first().evaluate((el) => parseFloat(getComputedStyle(el).fontSize))).toBeGreaterThanOrEqual(24);

    // Typing on the keyboard fills the line, in order.
    await input.focus();
    await expect(letters).toBeVisible();
    // No box around the line (Christian, 2026-11-28): keyboard focus shows on the blank being typed, which thickens.
    const current = letters.locator('[data-current]');
    const unfocusedWidth = await blanks.nth(1).evaluate((el) => parseFloat(getComputedStyle(el).borderBottomWidth));
    expect(await current.evaluate((el) => parseFloat(getComputedStyle(el).borderBottomWidth))).toBeGreaterThan(unfocusedWidth);
    await page.keyboard.type('Fixt');
    await expect(blanks.nth(0)).toHaveText('f');
    await expect(blanks.nth(3)).toHaveText('t');
    await expect(blanks.nth(4)).toHaveText('');
    // Backspace takes a letter back.
    await page.keyboard.press('Backspace');
    await expect(blanks.nth(3)).toHaveText('');

    await input.fill('notaname');
    await input.press('Enter');
    await expect(question(page).locator('[data-feedback="wrong"]')).toContainText('✗ Not this one: You typed');
    await expect(question(page).locator('[data-feedback="wrong"]')).toContainText('Try again, or choose show me.');
    await expect(input).toBeFocused();

    // Learn the answer from "show me" on this question, then type the next one from what is left.
    await question(page).getByRole('button', { name: 'show me' }).click();
    const first = ((await question(page).locator('[data-feedback="shown"]').textContent()) ?? '').replace(/^It is: /, '').replace(/\.$/, '');
    expect(NAMES).toContain(first);
    // The answer fills every blank.
    await expect(blanks.last()).not.toHaveText('');
    await expect(input).toHaveJSProperty('readOnly', true);

    const asked = [first];
    for (let step = 0; step < NAMES.length - 1; step++) {
      await question(page).getByRole('button', { name: 'Next', exact: true }).click();
      await expect(input).toHaveValue('');
      let found = '';
      // The line has one blank per letter and fixed gaps, so only names laid out like it can be typed in full: try
      // those (in capitals, with stray spaces: neither counts).
      const shape = await letters.locator('.lab-slot-word').evaluateAll((words) => words.map((word) => word.children.length).join(','));
      const fits = (name: string) => name.toLowerCase().split(/\s+/).map((word) => word.length).join(',') === shape;
      for (const name of NAMES.filter((n) => !asked.includes(n) && fits(n))) {
        await input.fill(`  ${name.toUpperCase()} `);
        await input.press('Enter');
        await expect(question(page).locator('[data-feedback]')).toContainText(name, { ignoreCase: true });
        if (await question(page).locator('[data-feedback="right"]').count()) {
          found = name;
          break;
        }
        await expect(question(page).locator('[data-feedback="wrong"]')).toBeVisible();
      }
      expect(found).not.toBe('');
      await expect(question(page).locator('[data-feedback="right"]')).toContainText(`✓ right: ${found}.`);
      asked.push(found);
    }

    // Every structure has been asked once: the round ends and can start again.
    await question(page).getByRole('button', { name: 'Next', exact: true }).click();
    await expect(question(page).getByText('Round done: every structure in this round has been asked.')).toBeVisible();
    await expect(question(page).getByTestId('anatomy-nameit-count')).toHaveText('Name it · 5 / 5');
    await question(page).getByRole('button', { name: 'Start again' }).click();
    await expect(question(page).getByTestId('anatomy-nameit-count')).toHaveText('Name it · 1 / 5');
    await noSidewaysScroll(page);
    expect((await new AxeBuilder({ page }).withTags(axeTags).analyze()).violations).toEqual([]);
  });

  test('a letter past the last blank is not taken, and the switch keeps what was typed', async ({ page }) => {
    await openLab(page);
    await startNameIt(page);
    const input = question(page).getByLabel('Type its name');
    await input.fill('abc');
    await question(page).getByRole('button', { name: 'Four choices' }).click();
    await expect(question(page).getByLabel('Type its name')).toHaveCount(0);
    await expect(question(page).getByRole('group', { name: 'pick its name' }).getByRole('button')).toHaveCount(4);
    await question(page).getByRole('button', { name: 'Type it' }).click();
    await expect(question(page).getByLabel('Type its name')).toHaveValue('abc');
    await question(page).getByLabel('Type its name').fill('abcdefghijklmnopqrstuvwxyz');
    await expect(question(page).getByLabel('Type its name')).toHaveValue('abc');
  });

  test('the model turns by itself during a question and the remote pauses it and moves the view', async ({ page }) => {
    await openLab(page);
    await startNameIt(page);
    await openRemote(page);
    const spin = remote(page).getByTestId('anatomy-spin');
    await expect(spin).toHaveAttribute('aria-pressed', 'true');
    // The remote sits in the lower right corner of the screen, beside the answer area, not over it.
    const stage = (await page.getByTestId('anatomy-stage').boundingBox())!;
    const at = (await remote(page).boundingBox())!;
    expect(at.x + at.width).toBeGreaterThan(stage.x + stage.width * 0.6);
    const answer = (await question(page).boundingBox())!;
    const overlap = at.x < answer.x + answer.width && at.x + at.width > answer.x && at.y < answer.y + answer.height && at.y + at.height > answer.y;
    expect(overlap).toBe(false);
    for (const name of ['Undo', 'Tilt up', 'Turn left', 'Turn the model by itself', 'Turn right', 'Tilt down', 'Zoom out', 'Zoom in']) {
      const box = (await remote(page).getByRole('button', { name, exact: true }).boundingBox())!;
      expect(box.width, name).toBeGreaterThanOrEqual(44);
      expect(box.height, name).toBeGreaterThanOrEqual(44);
    }
    await spin.click();
    await expect(spin).toHaveAttribute('aria-pressed', 'false');
    // The next question leaves the student's choice alone: still paused.
    await question(page).getByRole('button', { name: 'Next', exact: true }).click();
    await expect(spin).toHaveAttribute('aria-pressed', 'false');
    await remote(page).getByRole('button', { name: 'Turn left', exact: true }).click();
    await spin.click();
    await expect(spin).toHaveAttribute('aria-pressed', 'true');
    // Stopping name it ends the question and leaves the model as it is.
    await question(page).getByRole('button', { name: 'Stop name it' }).click();
    await expect(question(page)).toHaveCount(0);
    await expect(page.getByTestId('anatomy-rail')).toBeAttached();
  });

  test('with reduced motion the model does not turn by itself during a question', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await openLab(page);
    await startNameIt(page);
    await openRemote(page);
    await expect(remote(page).getByTestId('anatomy-spin')).toHaveAttribute('aria-pressed', 'false');
  });

  test('"see it alone" hides the rest and stopping puts back exactly what was showing', async ({ page }) => {
    await openLab(page);
    // Hide one shape first: it must still be hidden after the round.
    await list(page).getByRole('button', { name: 'fixture slab E', exact: true }).click();
    await page.getByRole('button', { name: 'hide fixture slab E' }).click();
    await expect(list(page).getByRole('button', { name: /^fixture slab E/ })).toContainText('(hidden)');

    await startNameIt(page);
    // Four shapes are showing, so the hidden one is never asked: its name can still be a wrong choice.
    const alone = question(page).getByRole('button', { name: 'See it alone' });
    await expect(alone).toHaveAttribute('aria-pressed', 'false');
    await alone.click();
    await expect(alone).toHaveAttribute('aria-pressed', 'true');
    await question(page).getByRole('button', { name: 'Next', exact: true }).click();
    await expect(alone).toHaveAttribute('aria-pressed', 'true');

    await question(page).getByRole('button', { name: 'Stop name it' }).click();
    await expect(page.getByTestId('anatomy-list-paused')).toHaveCount(0);
    for (const name of NAMES.slice(0, 4)) {
      await expect(list(page).getByRole('button', { name, exact: true })).toBeVisible();
      await expect(list(page).getByRole('button', { name: new RegExp(`^${name}`) })).not.toContainText('(hidden)');
    }
    await expect(list(page).getByRole('button', { name: /^fixture slab E/ })).toContainText('(hidden)');
    await expect(page.getByRole('button', { name: 'labels' })).toBeEnabled();
  });

  test('a tap on the 3D view during "name it" never moves the highlight, and stopping it brings the list back', async ({ page }) => {
    await openLab(page);
    await startNameIt(page);
    const box = (await page.locator('canvas').boundingBox())!;
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 4);
    // No name is announced or shown by the tap.
    await expect(page.locator('p[aria-live="polite"].sr-only').filter({ hasText: /^selected / })).toHaveCount(0);
    await expect(page.locator('#anatomy-name-card')).toHaveCount(0);

    await question(page).getByRole('button', { name: 'Stop name it' }).click();
    await openLabPanels(page);
    await expect(page.getByRole('button', { name: 'Learn', exact: true })).toBeVisible();
    await expect(page.getByTestId('anatomy-list-paused')).toHaveCount(0);
    await expect(page.getByText(/^Find: /)).toHaveCount(0);
  });
});

test.describe('anatomy lab: worksheet', () => {
  test('makes a numbered picture with blanks, answers on request, the credit, and prints only the worksheet', async ({ page }) => {
    const errors = await watchErrors(page);
    await openLab(page);
    await page.getByRole('button', { name: 'Make a worksheet' }).click();
    await expect(sheet(page)).toBeVisible({ timeout: 20_000 });
    await expect(sheet(page).getByRole('heading', { name: 'Worksheet: test shapes (fixture)' })).toBeFocused();

    // The picture is a real 1080 × 1080 PNG, shown from a data: address the content security policy allows.
    const picture = sheet(page).getByRole('img');
    await expect(picture).toHaveAttribute('alt', /Numbered picture of test shapes \(fixture\)/);
    await expect.poll(() => picture.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth)).toBe(1080);
    expect(await picture.evaluate((img: HTMLImageElement) => img.naturalHeight)).toBe(1080);
    expect(await picture.getAttribute('src')).toMatch(/^data:image\/png;base64,/);

    // One blank per shape, numbered from 1, with no name on the page until the student asks.
    const rows = sheet(page).getByRole('list', { name: 'Names to fill in' }).getByRole('listitem');
    await expect(rows).toHaveCount(NAMES.length);
    const numbers = await rows.locator(':scope > span:first-child').allTextContents();
    expect(numbers).toEqual(NAMES.map((_, i) => `${i + 1}.`));
    for (const name of NAMES) await expect(sheet(page).getByText(name, { exact: true })).toHaveCount(0);

    // The credit is in words under the picture, and the draft note is there on a build that shows drafts.
    await expect(page.getByTestId('anatomy-worksheet-credit')).toContainText(FIXTURE_CREDIT);
    await expect(sheet(page).getByText('Draft · labels waiting for review')).toBeVisible();
    await noSidewaysScroll(page);
    expect((await new AxeBuilder({ page }).withTags(axeTags).analyze()).violations).toEqual([]);

    const answers = sheet(page).getByRole('button', { name: 'Show answers' });
    await answers.click();
    await expect(answers).toHaveAttribute('aria-pressed', 'true');
    const filled = await rows.allTextContents();
    expect(filled.map((row) => row.replace(/^\d+\./, '')).sort()).toEqual([...NAMES].sort());
    await answers.click();
    for (const name of NAMES) await expect(sheet(page).getByText(name, { exact: true })).toHaveCount(0);

    const save = sheet(page).getByRole('link', { name: 'save the picture' });
    await expect(save).toHaveAttribute('download', 'cueory-fixture-worksheet.png');

    // Printing marks the page, and with the mark only the worksheet is printed, without its buttons.
    await page.evaluate(() => { window.print = () => {}; });
    await sheet(page).getByRole('button', { name: 'Print worksheet' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-print-game', 'anatomy-worksheet');
    await page.emulateMedia({ media: 'print' });
    await expect(picture).toBeVisible();
    await expect(rows.first()).toBeVisible();
    await expect(page.getByTestId('anatomy-worksheet-credit')).toBeVisible();
    await expect(sheet(page).getByText('Draft · labels waiting for review')).toBeVisible();
    await expect(sheet(page).getByRole('button', { name: 'Print worksheet' })).toBeHidden();
    await expect(page.locator('canvas')).toBeHidden();
    await expect(page.locator('#anatomy-search')).toBeHidden();
    await expect(page.locator('body > header')).toBeHidden();
    await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
    await expect(page.locator('html')).not.toHaveAttribute('data-print-game', /.+/);
    await page.emulateMedia({ media: 'screen' });

    await sheet(page).getByRole('button', { name: 'Close worksheet' }).click();
    await expect(sheet(page)).toHaveCount(0);
    // WebKit's native <select> report is set aside, narrowly (csp-allow.ts, #862).
    expect(await withoutWebkitSelectReports(page, errors)).toEqual([]);
  });

  test('numbers only what is showing, and says why when nothing is', async ({ page }) => {
    await openLab(page);
    await list(page).getByRole('button', { name: 'fixture cube A', exact: true }).click();
    await page.getByRole('button', { name: 'isolate' }).click();
    await page.getByRole('button', { name: 'Make a worksheet' }).click();
    await expect(sheet(page)).toBeVisible({ timeout: 20_000 });
    const rows = sheet(page).getByRole('list', { name: 'Names to fill in' }).getByRole('listitem');
    await expect(rows).toHaveCount(1);
    await sheet(page).getByRole('button', { name: 'Show answers' }).click();
    await expect(rows).toHaveText(['1.fixture cube A']);
    await sheet(page).getByRole('button', { name: 'Close worksheet' }).click();

    await page.getByRole('button', { name: 'hide fixture cube A' }).click();
    await page.getByRole('button', { name: 'Make a worksheet' }).click();
    await expect(page.getByTestId('anatomy-worksheet-status')).toHaveText('Show at least one structure to make a worksheet.');
    await expect(sheet(page)).toHaveCount(0);
  });
});

test.describe('anatomy lab: download notes and lesson links', () => {
  test('the lab opens on its own: no cover, no download note, no sideways scroll', async ({ page }) => {
    await page.goto(URL);
    await expect(page.locator('canvas')).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId('anatomy-cover-note')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'open the anatomy lab' })).toHaveCount(0);
    await page.goto('/preview/anatomy-lab');
    await expect(page.locator('canvas')).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId('anatomy-cover-note')).toHaveCount(0);
    await noSidewaysScroll(page);
  });

  test('a link can open the lab on one structure, and a bad link falls back to the normal first view', async ({ page }) => {
    await openLab(page, `${URL}&structure=FIX003`);
    await expect(page.getByRole('heading', { name: 'fixture block C' })).toBeVisible({ timeout: 20_000 });
    await expect(page.locator('p[aria-live="polite"].sr-only').filter({ hasText: 'selected fixture block C' })).toHaveCount(1);

    for (const bad of ['structure=NOPE999', `structure=${encodeURIComponent('<img src=x onerror=alert(1)>')}`, 'system=no-such-system', `system=${encodeURIComponent('../x')}`]) {
      await openLab(page, `${URL}&${bad}`);
      await expect(page.locator('#anatomy-name-card')).toHaveCount(0);
      await expect(list(page).getByRole('button', { name: 'fixture cube A', exact: true })).toBeEnabled();
    }
  });
});
