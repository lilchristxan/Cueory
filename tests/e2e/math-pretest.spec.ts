import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { PRACTICE_LESSON } from '../../src/math/adaptive';

/**
 * The med math pre-test: the card on the course home, the question flow, the results screen, "Start with my first gap",
 * and what the course page shows afterwards. The Playwright projects supply phone 390, tablet 820, desktop 1440 and
 * the Evening palette. Questions come from the existing sample items (content/samples/math-practice.json).
 */
const samples = JSON.parse(readFileSync('content/samples/math-practice.json', 'utf8')) as {
  problems: { quiz: { rightIndex: number }; 'is-this-safe': { rightIndex: number } };
};
const axeTags = ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'];
const RIGHT: Record<string, number> = { quiz: samples.problems.quiz.rightIndex, 'is-this-safe': samples.problems['is-this-safe'].rightIndex };

async function ready(page: Page, components: readonly string[]) {
  await Promise.all(components.map((name) =>
    expect(page.locator(`astro-island[component-url*="${name}"]:not([ssr])`)).toHaveCount(1, { timeout: 15_000 }),
  ));
}

async function openTest(page: Page): Promise<number> {
  await page.goto('/learn/math/pretest');
  await ready(page, ['MathPretest']);
  const count = page.getByTestId('pretest-count');
  await expect(count).toHaveText(/^Question 1 of \d+$/);
  return Number(/of (\d+)/.exec((await count.textContent()) ?? '')![1]);
}

/**
 * Gives up on question n with the one skip control it shows: the board's own "don't know?" (quiz) or the pre-test skip.
 * It first waits for question n's own count line, so it never looks at the previous question's board while the next one renders.
 */
async function skipIt(page: Page, n: number, total: number) {
  await expect(page.getByTestId('pretest-count')).toHaveText(`Question ${n} of ${total}`);
  const own = page.getByRole('button', { name: "don't know?" });
  if (await own.count()) await own.click();
  else await page.getByTestId('pretest-skip').click();
}

const noSidewaysScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth && document.body.scrollWidth <= window.innerWidth);

/** What one question showed while the walk below passed it. */
interface Seen { activity: string; ownSkip: number; testSkip: number; order: number; chart: number; label: number; find: string; onHand: boolean; art: number; oldLabel: number; sideways: boolean }

/** The item id of each question, in the order the page asks them: read from the props the page hands its island. */
async function itemsAsked(page: Page): Promise<string[]> {
  const props = JSON.parse((await page.locator('astro-island[component-url*="MathPretest"]').getAttribute('props'))!) as Record<string, unknown>;
  // Astro writes every value as [type, value]: 0 is a plain value or an object, 1 is a list.
  const read = (pair: unknown): unknown => {
    const [type, value] = pair as [number, unknown];
    if (type === 1) return (value as unknown[]).map(read);
    if (type !== 0) throw new Error(`the page's props hold a value of type ${type}`);
    return value !== null && typeof value === 'object' ? Object.fromEntries(Object.entries(value).map(([key, inner]) => [key, read(inner)])) : value;
  };
  return (read(props.questions) as { item: string }[]).map((question) => question.item);
}

/**
 * Goes through the whole pre-test. The first time each item is asked is `first`'s, with real taps and full checks. The
 * test asks up to 20 questions a module, but its samples hold only a few items, so most later questions repeat one
 * already checked: those are passed inside the page, pressing the same buttons, because a tap from outside costs
 * Safari's engine seconds and 32 of them outlast a test. What each question showed comes back, one entry per question.
 */
async function walk(page: Page, total: number, first: (n: number, activity: string) => Promise<void>, right: Record<string, number> = {}): Promise<Seen[]> {
  const seen: Seen[] = [];
  const items = await itemsAsked(page);
  expect(items).toHaveLength(total);
  const known: string[] = [];
  while (seen.length < total) {
    const passed = await page.evaluate(async ({ from, total: last, items: asked, known: repeats, right: answers }) => {
      const find = <T extends HTMLElement>(id: string) => document.querySelector<T>(`[data-testid="${id}"]`);
      const all = (selector: string) => document.querySelectorAll(selector).length;
      const ownSkip = () => [...document.querySelectorAll('button')].filter((b) => b.textContent?.trim().toLowerCase() === "don't know?");
      const until = async (what: string, ok: () => boolean) => {
        const end = performance.now() + 10_000;
        while (!ok()) {
          if (performance.now() > end) throw new Error(what);
          await new Promise((resolve) => setTimeout(resolve, 10));
        }
      };
      const out: Seen[] = [];
      const press = (button: HTMLButtonElement | null | undefined, name: string) => {
        if (!button || button.disabled || button.getAttribute('aria-disabled') === 'true') throw new Error(`${name} can't be pressed`);
        button.click();
      };
      for (let n = from; n <= last; n++) {
        await until(`question ${n} never came`, () => find('pretest-count')?.textContent === `Question ${n} of ${last}`);
        const activity = find('board-root')!.dataset.practicePage!;
        const order = find('pretest-order');
        out.push({
          activity, ownSkip: ownSkip().length, testSkip: all('[data-testid="pretest-skip"]'), order: all('[data-testid="pretest-order"]'),
          chart: all('[data-testid="pretest-order"] [data-testid="pretest-chart"]'), label: all('[data-testid="pretest-order"] [data-testid="pretest-label"]'),
          find: order?.querySelector('.mb-order-row[data-b="true"] dt')?.textContent ?? '',
          onHand: [...(order?.querySelectorAll('*') ?? [])].some((e) => e.textContent?.trim().toLowerCase() === 'on hand'),
          art: all('img.mb-art'), oldLabel: all('.mb-label'),
          sideways: document.documentElement.scrollWidth > window.innerWidth || document.body.scrollWidth > window.innerWidth,
        });
        if (!repeats.includes(asked[n - 1]!)) return out;
        if (activity in answers) {
          press(find<HTMLButtonElement>(`choice-${answers[activity]! + 1}`), 'the answer');
          await until('the check button never woke', () => { const b = find<HTMLButtonElement>('primary-action'); return !!b && !b.disabled && b.getAttribute('aria-disabled') !== 'true'; });
          press(find<HTMLButtonElement>('primary-action'), 'the check button');
        } else press(ownSkip()[0] ?? find<HTMLButtonElement>('pretest-skip'), 'the skip button');
      }
      return out;
    }, { from: seen.length + 1, total, items, known, right });
    seen.push(...passed);
    const item = items[seen.length - 1]!;
    if (!known.includes(item)) {
      await first(seen.length, passed.at(-1)!.activity);
      known.push(item);
    }
  }
  await expect(page.getByTestId('pretest-results')).toBeVisible();
  return seen;
}

/** Skips every question. */
const skipAll = (page: Page, total: number) => walk(page, total, (n) => skipIt(page, n, total));

/** Answers every question: the multiple-choice ones right, the others skipped. Returns how many were answered right. */
async function runTest(page: Page, total: number): Promise<number> {
  const seen = await walk(page, total, async (n, activity) => {
    if (!(activity in RIGHT)) return skipIt(page, n, total);
    await page.getByTestId(`choice-${RIGHT[activity]! + 1}`).click();
    await page.getByTestId('primary-action').click();
  }, RIGHT);
  return seen.filter((question) => question.activity in RIGHT).length;
}

test.describe('the pre-test card on the course home', () => {
  test('is one clear card near the top with one button, and nothing sideways', async ({ page }) => {
    await page.goto('/learn/math');
    await ready(page, ['MathPretestCard', 'MathCourseUnits']);
    const card = page.getByTestId('pretest-card');
    await expect(card).toBeVisible();
    await expect(card.getByRole('heading', { level: 2, name: 'Pre-test' })).toBeVisible();
    await expect(card.getByTestId('pretest-line')).toHaveText(/^Find out what you already know and where your gaps are\. About \d+ questions\.$/);
    await expect(card.getByRole('link', { name: 'Start pre-test' })).toHaveAttribute('href', '/learn/math/pretest');
    // One heading, one line, one button: nothing else in the card.
    expect(await card.locator('p').count()).toBe(1);
    expect(await card.locator('a, button').count()).toBe(1);
    const box = (await card.getByRole('link').boundingBox())!;
    expect(box.height).toBeGreaterThanOrEqual(44);
    // Above the units list.
    const units = await page.getByTestId('math-units').boundingBox();
    expect((await card.boundingBox())!.y).toBeLessThan(units!.y);
    expect(await noSidewaysScroll(page)).toBe(true);
    const axe = await new AxeBuilder({ page }).withTags(axeTags).analyze();
    expect(axe.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`)).toEqual([]);
  });
});

test.describe('the order on a chart, with the drug label', () => {
  test('shows the chart, the label and the Find line instead of Order / On hand / Find rows, and no bottle picture', async ({ page }) => {
    test.setTimeout(120_000);
    const total = await openTest(page);
    const noOrder = ['is-this-safe', 'measure-it'];
    const seen = await walk(page, total, async (n, activity) => {
      if (!noOrder.includes(activity)) {
        const order = page.getByTestId('pretest-order');
        await expect(order).toBeVisible();
        await expect(order.getByTestId('pretest-chart')).toBeVisible();
        await expect(order.getByRole('region', { name: 'Chart' })).toBeVisible();
        await expect(order.getByText('Active order')).toBeVisible();
        // The text rows are gone: no "On hand" row, and the medicine bottle and tablet pictures are not on the card.
        await expect(order.getByText('On hand', { exact: true })).toHaveCount(0);
        await expect(page.locator('img.mb-art')).toHaveCount(activity === 'pump' ? 1 : 0);
        await expect(page.locator('.mb-label')).toHaveCount(0);
        if (activity !== 'pump') {
          // The realistic label, drawn by the shared drug label, still marked as a practice label; "Find" stays as the question.
          const label = order.getByTestId('pretest-label');
          await expect(label).toBeVisible();
          await expect(label).toHaveAccessibleName(/^Drug label: /);
          await expect(label.locator('text', { hasText: 'Practice label. Not a real drug.' })).toHaveCount(1);
          await expect(order.locator('.mb-order-row[data-b="true"] dt')).toHaveText('Find');
        }
        expect(await noSidewaysScroll(page)).toBe(true);
      } else {
        await expect(page.getByTestId('pretest-order')).toHaveCount(0);
      }
      await skipIt(page, n, total);
    });
    // The same on every question, not only the first time an item is asked.
    for (const [at, q] of seen.entries()) {
      const ordered = !noOrder.includes(q.activity);
      const pump = q.activity === 'pump';
      expect(q, `question ${at + 1} (${q.activity})`).toMatchObject({
        order: ordered ? 1 : 0, chart: ordered ? 1 : 0, onHand: false,
        ...(ordered ? { label: pump ? 0 : 1, art: pump ? 1 : 0, oldLabel: 0, sideways: false } : {}),
        ...(ordered && !pump ? { find: 'Find' } : {}),
      });
    }
    expect([...new Set(seen.map((q) => q.activity).filter((activity) => !noOrder.includes(activity)))].sort()).toEqual(['pump', 'quiz', 'step-builder']);
  });

  test('the first question keeps the step-by-step walkthrough: tiles, cancelling and the placed tile', async ({ page }) => {
    await openTest(page);
    await expect(page.getByTestId('board-root')).toHaveAttribute('data-practice-page', 'step-builder');
    await expect(page.getByTestId('step-empty')).toBeVisible();
    await page.getByTestId('tray-strength').click();
    await expect(page.getByTestId('step-cancel')).toContainText('cancels');
    await expect(page.getByTestId('tray-strength')).toContainText('Placed');
    // The question sits in its own shaded rectangle with the chart, the label and the Find line inside it.
    const order = page.getByTestId('pretest-order');
    await expect(order).toHaveClass(/mb-order/);
    await expect(order.getByTestId('pretest-chart')).toBeVisible();
    await expect(order.getByTestId('pretest-label')).toBeVisible();
  });

  test('is unchanged on the practice page: the order rows and the bottle picture are still there', async ({ page }) => {
    await page.goto('/learn/math/oral-meds/practice/step-builder');
    await expect(page.getByTestId('board-root')).toBeVisible();
    await expect(page.getByTestId('pretest-order')).toHaveCount(0);
    await expect(page.getByText('On hand', { exact: true })).toBeVisible();
    // A phone hides the picture, so check that it is on the page, not that it shows.
    await expect(page.locator('img.mb-art')).toHaveCount(1);
  });
});

test.describe('taking the pre-test', () => {
  test('shows one question at a time with its count and a skip button, and no explanation', async ({ page }) => {
    const total = await openTest(page);
    expect(total).toBeGreaterThan(1);
    await expect(page.locator('h1')).toHaveCount(1);
    await expect(page.locator('h1')).toHaveText('Med math pre-test');
    await expect(page.getByTestId('pretest-skip')).toHaveText("Skip — I don't know this yet");
    // The board hides its kicker line on a phone, so check that it is there, not that it shows.
    await expect(page.getByText('Pre-test · Sample question')).toHaveCount(1);
    expect((await page.getByTestId('pretest-skip').boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await expect(page.getByTestId('board-root')).toBeVisible();
    // No site navigation on a study screen.
    await expect(page.locator('nav[aria-label="Main"], nav[aria-label="Main navigation"]')).toHaveCount(0);
    expect(await noSidewaysScroll(page)).toBe(true);
    const axe = await new AxeBuilder({ page }).withTags(axeTags).analyze();
    expect(axe.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`)).toEqual([]);
    // Skipping moves on at once and shows no rationale or feedback.
    await skipIt(page, 1, total);
    await expect(page.getByTestId('pretest-count')).toHaveText(`Question 2 of ${total}`);
    await expect(page.locator('[data-testid$="-feedback"], [data-testid="step-format"]')).toHaveCount(0);
  });

  test('saves nothing until the last answer, and leaving restarts it', async ({ page }) => {
    const total = await openTest(page);
    await skipIt(page, 1, total);
    await expect(page.getByTestId('pretest-count')).toHaveText(`Question 2 of ${total}`);
    expect(await page.evaluate(() => localStorage.getItem('cueory-adaptive'))).toBeNull();
    await page.reload();
    await ready(page, ['MathPretest']);
    await expect(page.getByTestId('pretest-count')).toHaveText(`Question 1 of ${total}`);
  });

  test('start, answer or skip, results, then "Start with my first gap" opens that skill', async ({ page }) => {
    test.setTimeout(120_000);
    await page.goto('/learn/math');
    await ready(page, ['MathPretestCard']);
    await page.getByRole('link', { name: 'Start pre-test' }).click();
    // Wait for the new page before waiting for its islands, or a still-unhydrated button could take the first tap.
    await page.waitForURL('**/learn/math/pretest');
    await ready(page, ['MathPretest']);
    const total = Number(/of (\d+)/.exec((await page.getByTestId('pretest-count').textContent()) ?? '')![1]);
    const right = await runTest(page, total);
    expect(right).toBeGreaterThan(0);

    // Results: every tested skill says Right or gap in words and has its own shape, and each module shows its score.
    const results = page.getByTestId('pretest-results');
    await expect(results.getByRole('heading', { level: 1, name: 'Your results' })).toBeFocused();
    const known = results.locator('[data-status="known"]');
    const gaps = results.locator('[data-status="gap"]');
    expect(await known.count()).toBe(right);
    expect(await gaps.count()).toBe(total - right);
    await expect(known.first()).toContainText('Right');
    await expect(gaps.first()).toContainText('Gap — start here');
    // Every module has fewer than 20 sample items, so none shows a pass or a skip: only its score, and one note why.
    await expect(results.getByTestId('module-score').first()).toHaveText(/^\d+ of \d+ right$/);
    await expect(results.getByTestId('module-passed')).toHaveCount(0);
    await expect(results.getByTestId('module-below')).toHaveCount(0);
    await expect(results.locator('[data-passed="true"]')).toHaveCount(0);
    await expect(page.getByTestId('pretest-short-note')).toHaveText('A module can be skipped once it has 20 pre-test questions.');
    for (const status of ['known', 'gap']) await expect(results.locator(`[data-status="${status}"] svg[data-status-icon="${status}"]`).first()).toHaveCount(1);
    await expect(page.getByTestId('pretest-sample-note')).toHaveText('These are sample questions, so results are a preview.');
    await expect(page.getByTestId('pretest-unsaved')).toHaveCount(0);
    await expect(page.getByTestId('pretest-summary')).toHaveText(new RegExp(`^0 modules you can skip, ${total - right} gaps? to work on\\.$`));
    await expect(page.getByTestId('pretest-back')).toHaveAttribute('href', '/learn/math');
    expect(await noSidewaysScroll(page)).toBe(true);
    const axe = await new AxeBuilder({ page }).withTags(axeTags).analyze();
    expect(axe.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`)).toEqual([]);

    // Only the existing on-device record was written, with pre-test answers only.
    const stored = await page.evaluate(() => ({
      keys: Object.keys(localStorage).filter((k) => k.startsWith('cueory-adaptive')),
      events: (JSON.parse(localStorage.getItem('cueory-adaptive') ?? '{"events":[]}') as { events: { activity: string }[] }).events,
    }));
    expect(stored.keys).toEqual(['cueory-adaptive']);
    expect(stored.events).toHaveLength(total);
    expect(stored.events.every((e) => e.activity.startsWith('pretest-'))).toBe(true);

    // The first gap is the first gap-status skill in course order, and the button opens it.
    const first = await gaps.first().getAttribute('href');
    const button = page.getByTestId('pretest-first-gap');
    await expect(button).toHaveText('Start with my first gap');
    await expect(button).toHaveAttribute('href', first!);
    await button.click();
    await expect(page).toHaveURL(new RegExp(`${first}$`));
    await expect(page.getByTestId('board-root')).toBeVisible();

    // Back on the course page: no module to skip, Up next at the first gap, mastery untouched, card is one line + Retake.
    await page.goto('/learn/math');
    await ready(page, ['MathPretestCard', 'MathCourseUpNext', 'MathCourseUnits']);
    // No module has a full set of 20 questions, so none can be skipped, however many were right.
    await expect(page.getByTestId('can-skip')).toHaveCount(0);
    await expect(page.getByTestId('math-continue').locator('[data-next]')).toHaveAttribute('data-next', first!);
    await expect(page.getByTestId('math-continue')).toContainText('0%');
    await expect(page.locator('[data-skill][data-level]:not([data-level="not-started"])')).toHaveCount(0);
    const card = page.getByTestId('pretest-card');
    await expect(card.getByTestId('pretest-line')).toHaveText(`0 modules you can skip, ${total - right} ${total - right === 1 ? 'gap' : 'gaps'} to work on.`);
    await expect(card.getByRole('link', { name: 'Retake' })).toHaveAttribute('href', '/learn/math/pretest');
    expect(await card.locator('p').count()).toBe(1);
    expect(await noSidewaysScroll(page)).toBe(true);
  });

  test('a skipped question counts as a gap, so skipping everything leaves nothing to skip', async ({ page }) => {
    test.setTimeout(120_000);
    const total = await openTest(page);
    expect(await skipAll(page, total)).toHaveLength(total);
    const results = page.getByTestId('pretest-results');
    await expect(results).toBeVisible();
    expect(await results.locator('[data-status="known"]').count()).toBe(0);
    expect(await results.locator('[data-status="gap"]').count()).toBe(total);
    await page.goto('/learn/math');
    await ready(page, ['MathCourseUnits']);
    await expect(page.getByTestId('can-skip')).toHaveCount(0);
  });

  test('the whole pre-test and its results work from the keyboard alone', async ({ page }, info) => {
    test.skip(!!info.project.use.hasTouch, 'keyboard path runs in the mouse projects');
    test.setTimeout(120_000);
    const total = await openTest(page);
    // Tabs to the question's one skip control: the pre-test skip, or the quiz board's own "don't know?".
    const tabToSkip = async () => {
      for (let i = 0; i < 120; i++) {
        if (await page.evaluate(() => document.activeElement?.getAttribute('data-testid') === 'pretest-skip' || document.activeElement?.textContent === "Don't know?")) return;
        await page.keyboard.press('Tab');
      }
      throw new Error('could not reach the skip control by Tab');
    };
    const tabTo = async (testId: string) => {
      for (let i = 0; i < 120; i++) {
        if (await page.evaluate((id) => document.activeElement?.getAttribute('data-testid') === id, testId)) return;
        await page.keyboard.press('Tab');
      }
      throw new Error(`could not reach ${testId} by Tab`);
    };
    for (let n = 1; n <= total; n++) {
      await expect(page.getByTestId('pretest-count')).toHaveText(`Question ${n} of ${total}`);
      // After the first question, focus lands on the new question's count line so the number is announced.
      if (n > 1) await expect(page.getByTestId('pretest-count')).toBeFocused();
      await tabToSkip();
      await page.keyboard.press('Enter');
    }
    await expect(page.getByRole('heading', { level: 1, name: 'Your results' })).toBeFocused();
    await tabTo('pretest-first-gap');
    const href = await page.getByTestId('pretest-first-gap').getAttribute('href');
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(new RegExp(`${href}$`));
  });

  test('the results screen reflows at 32px root text with no sideways scroll', async ({ page }) => {
    test.setTimeout(120_000);
    const total = await openTest(page);
    await skipAll(page, total);
    await expect(page.getByTestId('pretest-results')).toBeVisible();
    await page.evaluate(() => document.documentElement.style.setProperty('font-size', '32px', 'important'));
    expect(await noSidewaysScroll(page)).toBe(true);
    const clipped = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>('a, button')].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && (r.right > document.documentElement.clientWidth + 1 || r.left < -1); }).map((e) => e.textContent?.trim()));
    expect(clipped).toEqual([]);
  });
});

test.describe('a module with 20 questions', () => {
  /** One module's saved pre-test: 20 distinct items, `right` of them right. Made up for the test, never shipped. */
  async function seed(page: Page, module: string, right: number) {
    const lesson = PRACTICE_LESSON[module]!;
    await page.goto('/learn/math');
    await ready(page, ['MathPretestCard', 'MathCourseUnits']);
    await page.evaluate(({ lesson: l, right: r }) => {
      const at = Date.now() - 60_000;
      const events = Array.from({ length: 20 }, (_, i) => ({
        course: 'med-math', module: l.split('-')[0], lesson: l, concept: l, level: 'apply', item: `pretest-item-${i + 1}`, activity: 'pretest-quiz',
        correct: i < r, day: new Date(at).toISOString().slice(0, 10), at: at + i,
      }));
      localStorage.setItem('cueory-adaptive', JSON.stringify({ version: 1, events }));
    }, { lesson, right });
    await page.reload();
    await ready(page, ['MathPretestCard', 'MathCourseUnits']);
  }

  test('18 of 20 right marks only that module "Can skip", and the card counts it', async ({ page }) => {
    await seed(page, 'oral-meds', 18);
    const skips = page.getByTestId('can-skip');
    await expect(skips).toHaveCount(1);
    await expect(skips).toHaveText('Can skip');
    await expect(page.locator('[data-module="oral-meds"]').filter({ has: skips })).toHaveCount(1);
    await expect(page.getByTestId('pretest-line')).toContainText('1 module you can skip');
    expect(await noSidewaysScroll(page)).toBe(true);
    const axe = await new AxeBuilder({ page }).withTags(axeTags).analyze();
    expect(axe.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`)).toEqual([]);
  });

  test('17 of 20 right leaves the module open', async ({ page }) => {
    await seed(page, 'oral-meds', 17);
    await expect(page.getByTestId('can-skip')).toHaveCount(0);
    await expect(page.getByTestId('pretest-line')).toContainText('0 modules you can skip');
  });
});

test.describe('without JavaScript', () => {
  test.use({ javaScriptEnabled: false });
  test('the pre-test page says it needs JavaScript and links back to the course', async ({ page }) => {
    await page.goto('/learn/math/pretest');
    const message = page.getByTestId('pretest-nojs');
    await expect(message).toBeVisible();
    await expect(message).toContainText('The pre-test needs JavaScript.');
    await expect(message.getByRole('link', { name: 'go back to the course' })).toHaveAttribute('href', '/learn/math');
  });
});

test.describe('one skip control per question', () => {
  test('a quiz question shows its own "don\'t know?" and no second skip; the others show the pre-test skip', async ({ page }) => {
    test.setTimeout(120_000);
    const total = await openTest(page);
    const seen = await walk(page, total, async (n, activity) => {
      await expect(page.getByTestId('pretest-skip')).toHaveCount(activity === 'quiz' ? 0 : 1);
      await expect(page.getByRole('button', { name: "don't know?" })).toHaveCount(activity === 'quiz' ? 1 : 0);
      await skipIt(page, n, total);
    });
    for (const [at, q] of seen.entries()) {
      expect([q.ownSkip, q.testSkip], `question ${at + 1} (${q.activity})`).toEqual(q.activity === 'quiz' ? [1, 0] : [0, 1]);
    }
    expect(new Set(seen.map((q) => q.activity === 'quiz')).size).toBe(2);
    // Giving up on the quiz counts as a gap too.
    await expect(page.getByTestId('pretest-results').locator('[data-status="known"]')).toHaveCount(0);
  });
});

test.describe('a browser that will not save', () => {
  test('the results say so in a status line', async ({ page }) => {
    test.setTimeout(120_000);
    await page.addInitScript(() => {
      const real = Storage.prototype.setItem;
      Storage.prototype.setItem = function (key: string, value: string) { if (key === 'cueory-adaptive') throw new Error('blocked'); return real.call(this, key, value); };
    });
    const total = await openTest(page);
    await skipAll(page, total);
    const note = page.getByRole('status').filter({ hasText: "Your browser didn't save these results, so they won't show on the course page." });
    await expect(note).toBeVisible();
    await expect(page.getByTestId('pretest-results')).toBeVisible();
  });
});
