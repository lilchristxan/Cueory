import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';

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

/** Answers every question: the multiple-choice ones right, the others skipped. Returns how many were answered right. */
async function runTest(page: Page, total: number): Promise<number> {
  let right = 0;
  for (let n = 1; n <= total; n++) {
    await expect(page.getByTestId('pretest-count')).toHaveText(`Question ${n} of ${total}`);
    const activity = (await page.getByTestId('board-root').getAttribute('data-practice-page'))!;
    if (activity in RIGHT) {
      await page.getByTestId(`choice-${RIGHT[activity]! + 1}`).click();
      await page.getByTestId('primary-action').click();
      right++;
    } else {
      await skipIt(page, n, total);
    }
  }
  await expect(page.getByTestId('pretest-results')).toBeVisible();
  return right;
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
    await page.goto('/learn/math');
    await ready(page, ['MathPretestCard']);
    await page.getByRole('link', { name: 'Start pre-test' }).click();
    // Wait for the new page before waiting for its islands, or a still-unhydrated button could take the first tap.
    await page.waitForURL('**/learn/math/pretest');
    await ready(page, ['MathPretest']);
    const total = Number(/of (\d+)/.exec((await page.getByTestId('pretest-count').textContent()) ?? '')![1]);
    const right = await runTest(page, total);
    expect(right).toBeGreaterThan(0);

    // Results: every tested skill says known or gap in words and has its own shape; the rest say "Not tested".
    const results = page.getByTestId('pretest-results');
    await expect(results.getByRole('heading', { level: 1, name: 'Your results' })).toBeFocused();
    const known = results.locator('[data-status="known"]');
    const gaps = results.locator('[data-status="gap"]');
    expect(await known.count()).toBe(right);
    expect(await gaps.count()).toBe(total - right);
    expect(await results.locator('[data-status="not-tested"]').count()).toBeGreaterThan(0);
    await expect(known.first()).toContainText('You know this — you can skip it');
    await expect(gaps.first()).toContainText('Gap — start here');
    await expect(results.locator('[data-status="not-tested"]').first()).toContainText('Not tested');
    for (const status of ['known', 'gap', 'not-tested']) await expect(results.locator(`[data-status="${status}"] svg[data-status-icon="${status}"]`).first()).toHaveCount(1);
    await expect(page.getByTestId('pretest-sample-note')).toHaveText('These are sample questions, so results are a preview.');
    await expect(page.getByTestId('pretest-unsaved')).toHaveCount(0);
    await expect(page.getByTestId('pretest-summary')).toHaveText(new RegExp(`^${right} skills? you can skip, ${total - right} gaps? to work on, \\d+ not tested\\.$`));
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

    // Back on the course page: "Can skip" on the known skills, Up next at the first gap, mastery untouched, card is one line + Retake.
    await page.goto('/learn/math');
    await ready(page, ['MathPretestCard', 'MathCourseUpNext', 'MathCourseUnits']);
    await expect(page.getByTestId('can-skip')).toHaveCount(right);
    await expect(page.getByTestId('can-skip').first()).toHaveText('Can skip');
    await expect(page.locator('.mc-skill-sq:has([data-testid="can-skip"])').first()).toHaveAccessibleName(/, can skip$/);
    await expect(page.getByTestId('math-continue').locator('[data-next]')).toHaveAttribute('data-next', first!);
    await expect(page.getByTestId('math-continue')).toContainText('0%');
    await expect(page.locator('[data-skill][data-level]:not([data-level="not-started"])')).toHaveCount(0);
    const card = page.getByTestId('pretest-card');
    await expect(card.getByTestId('pretest-line')).toHaveText(`${right} ${right === 1 ? 'skill' : 'skills'} you can skip, ${total - right} ${total - right === 1 ? 'gap' : 'gaps'} to work on.`);
    await expect(card.getByRole('link', { name: 'Retake' })).toHaveAttribute('href', '/learn/math/pretest');
    expect(await card.locator('p').count()).toBe(1);
    expect(await noSidewaysScroll(page)).toBe(true);
  });

  test('a skipped question counts as a gap, so skipping everything leaves nothing to skip', async ({ page }) => {
    const total = await openTest(page);
    for (let n = 1; n <= total; n++) {
      await expect(page.getByTestId('pretest-count')).toHaveText(`Question ${n} of ${total}`);
      await skipIt(page, n, total);
    }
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
        if (await page.evaluate(() => document.activeElement?.getAttribute('data-testid') === 'pretest-skip' || document.activeElement?.textContent === "don't know?")) return;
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
    const total = await openTest(page);
    for (let n = 1; n <= total; n++) await skipIt(page, n, total);
    await expect(page.getByTestId('pretest-results')).toBeVisible();
    await page.evaluate(() => document.documentElement.style.setProperty('font-size', '32px', 'important'));
    expect(await noSidewaysScroll(page)).toBe(true);
    const clipped = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>('a, button')].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && (r.right > document.documentElement.clientWidth + 1 || r.left < -1); }).map((e) => e.textContent?.trim()));
    expect(clipped).toEqual([]);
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
    const total = await openTest(page);
    let sawQuiz = false;
    let sawOther = false;
    for (let n = 1; n <= total; n++) {
      await expect(page.getByTestId('pretest-count')).toHaveText(`Question ${n} of ${total}`);
      const activity = await page.getByTestId('board-root').getAttribute('data-practice-page');
      if (activity === 'quiz') {
        sawQuiz = true;
        await expect(page.getByTestId('pretest-skip')).toHaveCount(0);
        await expect(page.getByRole('button', { name: "don't know?" })).toHaveCount(1);
      } else {
        sawOther = true;
        await expect(page.getByTestId('pretest-skip')).toHaveCount(1);
        await expect(page.getByRole('button', { name: "don't know?" })).toHaveCount(0);
      }
      await skipIt(page, n, total);
    }
    expect(sawQuiz && sawOther).toBe(true);
    // Giving up on the quiz counts as a gap too.
    await expect(page.getByTestId('pretest-results').locator('[data-status="known"]')).toHaveCount(0);
  });
});

test.describe('a browser that will not save', () => {
  test('the results say so in a status line', async ({ page }) => {
    await page.addInitScript(() => {
      const real = Storage.prototype.setItem;
      Storage.prototype.setItem = function (key: string, value: string) { if (key === 'cueory-adaptive') throw new Error('blocked'); return real.call(this, key, value); };
    });
    const total = await openTest(page);
    for (let n = 1; n <= total; n++) await skipIt(page, n, total);
    const note = page.getByRole('status').filter({ hasText: "Your browser didn't save these results, so they won't show on the course page." });
    await expect(note).toBeVisible();
    await expect(page.getByTestId('pretest-results')).toBeVisible();
  });
});
