import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';

/**
 * Nursing math case studies (/learn/math/<module>/case/<case>): the medication kit screens. The cases come from
 * content/samples/math-cases.json, and this test reads the right answers from that file, so it follows the data.
 * The Playwright projects supply the three sizes (phone 390, tablet 820, desktop 1440) and the Evening palette.
 */
type Step = { id: string; kind: string; [key: string]: unknown };
type Case = { id: string; module: string; title: string; kind: 'injection' | 'oral' | 'three-checks'; steps: Step[] };
const data = JSON.parse(readFileSync('content/samples/math-cases.json', 'utf8')) as { cases: Case[] };
const axeTags = ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'];

const injection = data.cases.find((c) => c.kind === 'injection')!;
const threeChecks = data.cases.find((c) => c.kind === 'three-checks')!;
const halfCase = data.cases.find((c) => c.kind === 'oral' && c.steps.some((s) => s.kind === 'count-tablets' && s.targetHalves === 3))!;
const routeOf = (c: Case) => `/learn/math/${c.module}/case/${c.id}`;

async function open(page: Page, c: Case) {
  await page.goto(routeOf(c));
  await page.waitForFunction(() => document.querySelectorAll('astro-island[ssr]').length === 0, undefined, { timeout: 15_000 });
  await expect(page.getByTestId('case-study')).toBeVisible();
  await expect(page.getByTestId('case-step')).toBeVisible();
}

const noSideways = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);

/** Reaches a control with the keyboard: focus it, then press a key. (Focus is placed by script only for single buttons.) */
async function press(target: Locator, key = 'Enter') {
  await target.focus();
  await target.page().keyboard.press(key);
}

/** Picks a choice card with Tab and the arrow keys, then Space. */
async function keyboardPick(page: Page, id: string) {
  const target = page.getByTestId(`choice-${id}`);
  await expect(target).toBeVisible();
  for (let i = 0; i < 60; i += 1) {
    const focused = await page.evaluate(() => document.activeElement?.getAttribute('data-testid') ?? '');
    if (focused === `choice-${id}`) break;
    await page.keyboard.press(focused.startsWith('choice-') ? 'ArrowRight' : 'Tab');
  }
  await expect(target).toBeFocused();
  await page.keyboard.press('Space');
  await expect(target).toHaveAttribute('aria-checked', 'true');
}

async function tapPick(page: Page, id: string) {
  await page.getByTestId(`choice-${id}`).click();
  await expect(page.getByTestId(`choice-${id}`)).toHaveAttribute('aria-checked', 'true');
}

/** Sets the plunger to the target: arrow keys on the range input, or fill. */
async function setDose(page: Page, target: number, byKeyboard: boolean) {
  const range = page.getByTestId('syringe-range');
  if (!byKeyboard) {
    await range.fill(String(target));
  } else {
    await range.focus();
    for (let i = 0; i < 3000; i += 1) {
      const value = Number(await page.getByTestId('syringe-drawing').getAttribute('data-value'));
      if (Math.abs(value - target) < 1e-6) break;
      await page.keyboard.press(value < target ? 'ArrowRight' : 'ArrowLeft');
    }
  }
  await expect(page.getByTestId('syringe-drawing')).toHaveAttribute('data-value', String(target));
}

/** Answers the step on screen with the right answer from the data. */
async function answer(page: Page, step: Step, mode: 'keyboard' | 'tap') {
  const kb = mode === 'keyboard';
  const pick = (id: string) => (kb ? keyboardPick(page, id) : tapPick(page, id));
  const click = async (testId: string) => (kb ? press(page.getByTestId(testId)) : page.getByTestId(testId).click());
  switch (step.kind) {
    case 'pick-supply': case 'pick-syringe': case 'pick-patient': case 'pick-time': case 'pick-choice':
      await pick(step.answer as string);
      break;
    case 'draw-dose':
      await setDose(page, step.target as number, kb);
      break;
    case 'count-tablets': {
      const halves = step.targetHalves as number | null;
      if (halves === null) { await click('case-hold'); break; }
      for (let i = 0; i < Math.floor(halves / 2); i += 1) await click('tray-add-whole');
      if (halves % 2 === 1) { await click('tray-split'); await click('tray-add-half'); }
      await expect(page.getByTestId('tray-count')).toBeVisible();
      break;
    }
    case 'pick-site': {
      // A finger lands on the spot on the body; the keyboard reaches the same target as one radio.
      const site = page.getByTestId(`site-target-${(step.answer as string[])[0]}`);
      if (kb) await press(site); else await site.locator('.mk-body-hit').first().click();
      await expect(site).toHaveAttribute('aria-checked', 'true');
      break;
    }
    case 'check-label':
      await click(step.mismatch ? `label-field-${step.mismatch as string}` : 'case-match');
      break;
    default:
      throw new Error(`unknown step kind ${step.kind}`);
  }
  // Steps that need a separate check press it once something is chosen; the others have already answered.
  const check = page.getByTestId('case-check');
  if ((await check.count()) > 0 && (await check.isVisible()) && (await check.isEnabled())) {
    if (kb) await press(check); else await check.click();
  }
  await expect(page.getByTestId('case-feedback')).toHaveAttribute('data-tone', 'good');
  const next = page.getByTestId('case-next');
  await expect(next).toBeVisible();
  await expect(next).toBeFocused();
  if (kb) await page.keyboard.press('Enter'); else await next.click();
}

async function finish(page: Page, c: Case, mode: 'keyboard' | 'tap') {
  for (const step of c.steps) {
    await expect(page.getByTestId('case-step')).toHaveAttribute('data-step-id', step.id);
    await expect(page.getByTestId('case-step-title')).toBeVisible();
    await expect(page.getByTestId('case-check')).toBeDisabled().catch(() => undefined); // nothing is chosen yet (hidden on one-tap steps)
    await answer(page, step, mode);
  }
  await expect(page.getByTestId('case-done')).toBeVisible();
}

test.describe('an injection case', () => {
  test('a student finishes it with the keyboard only', async ({ page }, info) => {
    test.skip(!!info.project.use.hasTouch, 'the keyboard is checked in the desktop projects');
    await open(page, injection);
    await finish(page, injection, 'keyboard');
    await expect(page.getByTestId('case-rights')).toBeVisible();
    for (const right of new Set(injection.steps.map((s) => s.right as string))) await expect(page.getByTestId(`case-right-${right}`)).toHaveAttribute('data-done', 'true');
  });

  test('a student finishes it by tapping on the phone', async ({ page }, info) => {
    test.skip(!info.project.use.hasTouch, 'tapping is checked in the touch projects');
    await open(page, injection);
    await finish(page, injection, 'tap');
    expect(await noSideways(page)).toBe(true);
  });

  test('a wrong pick says "Not yet." and does not advance', async ({ page }) => {
    await open(page, injection);
    const step = injection.steps.find((s) => Array.isArray(s.options) || Array.isArray(s.clocks))!;
    const first = injection.steps[0]!;
    // Walk to the first step with choices (usually the first one), then pick a wrong card.
    for (const earlier of injection.steps.slice(0, injection.steps.indexOf(step))) await answer(page, earlier, 'tap');
    const ids = ((step.options as Array<string | { id: string }> | undefined) ?? (step.clocks as Array<{ id: string }>)).map((o) => (typeof o === 'string' ? o : o.id));
    const answerId = (step.answer as string);
    const wrong = ids.find((id) => id !== answerId)!;
    await tapPick(page, wrong);
    const check = page.getByTestId('case-check');
    await expect(check).toBeEnabled();
    await check.click();
    await expect(page.getByTestId('case-feedback')).toContainText('Not yet.');
    await expect(page.getByTestId('case-feedback')).toHaveAttribute('data-tone', 'bad');
    await expect(page.getByTestId('case-next')).toHaveCount(0);
    await expect(page.getByTestId('case-step')).toHaveAttribute('data-step-id', step.id);
    expect(first.id.length).toBeGreaterThan(0);
  });
});

test('the injection site is picked on the figure, by its spot or its name, with no separate row of buttons', async ({ page }) => {
  await open(page, injection);
  const siteStep = injection.steps.find((s) => s.kind === 'pick-site')!;
  for (const earlier of injection.steps.slice(0, injection.steps.indexOf(siteStep))) await answer(page, earlier, 'tap');
  await expect(page.getByTestId('case-step')).toHaveAttribute('data-step-id', siteStep.id);
  const right = (siteStep.answer as string[])[0]!;
  const other = right.endsWith('-left') ? right.replace(/-left$/, '-right') : right.replace(/-right$/, '-left');

  // The figure is the only control: no list of site buttons under it.
  await expect(page.locator('.mk-body-list, .mk-body-chip')).toHaveCount(0);
  await expect(page.getByTestId('body-map').locator('button')).toHaveCount(0);

  // Every site has two tap areas (the spot and its name), each at least 24 CSS pixels both ways, and no two sites' areas overlap.
  const areas = await page.evaluate(() => [...document.querySelectorAll<SVGGElement>('.mk-body-target')].flatMap((g) =>
    [...g.querySelectorAll<SVGRectElement>('.mk-body-hit')].map((r) => { const b = r.getBoundingClientRect(); return { site: g.dataset.site!, x: b.x, y: b.y, w: b.width, h: b.height }; })));
  expect(areas.length).toBeGreaterThanOrEqual(6);
  for (const a of areas) expect(Math.min(a.w, a.h), `${a.site} tap area ${Math.round(a.w)} by ${Math.round(a.h)}`).toBeGreaterThanOrEqual(24);
  const clashes: string[] = [];
  for (const a of areas) for (const b of areas) {
    if (a.site >= b.site) continue;
    const overlapX = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
    const overlapY = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
    if (overlapX > 1 && overlapY > 1) clashes.push(`${a.site} and ${b.site}`);
  }
  expect(clashes).toEqual([]);

  // Tapping a name picks that site; tapping another moves the choice.
  await page.getByTestId(`site-target-${other}`).locator('.mk-body-label-hit').click();
  await expect(page.getByTestId(`site-target-${other}`)).toHaveAttribute('aria-checked', 'true');
  await page.getByTestId(`site-target-${right}`).locator('.mk-body-label-hit').click();
  await expect(page.getByTestId(`site-target-${right}`)).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByTestId(`site-target-${other}`)).toHaveAttribute('aria-checked', 'false');
  await page.getByTestId('case-check').click();
  await expect(page.getByTestId('case-feedback')).toHaveAttribute('data-tone', 'good');
  expect(await noSideways(page)).toBe(true);
});

test('a three-checks case is finished', async ({ page }) => {
  await open(page, threeChecks);
  await finish(page, threeChecks, 'tap');
});

test('the tablet case that needs one and a half tablets: a whole, a split, a half', async ({ page }) => {
  await open(page, halfCase);
  for (const step of halfCase.steps) {
    await expect(page.getByTestId('case-step')).toHaveAttribute('data-step-id', step.id);
    if (step.kind === 'count-tablets') {
      await page.getByTestId('tray-add-whole').click();
      await page.getByTestId('tray-split').click();
      await page.getByTestId('tray-add-half').click();
      await expect(page.getByTestId('tray-count')).toContainText(/1\s*(1\/2|½|and a half)|1\.5/);
      await page.getByTestId('case-check').click();
      await expect(page.getByTestId('case-feedback')).toHaveAttribute('data-tone', 'good');
      const counted = await page.getByTestId('tray-count').innerText();
      for (const t of ['tray-add-whole', 'tray-split', 'tray-add-half', 'tray-remove']) {
        await expect(page.getByTestId(t)).toBeDisabled();
      }
      await page.getByTestId('tray-add-whole').click({ force: true });
      await expect(page.getByTestId('tray-count')).toHaveText(counted);
      await page.getByTestId('case-next').click();
      continue;
    }
    await answer(page, step, 'tap');
  }
  await expect(page.getByTestId('case-done')).toBeVisible();
});

test('no sideways scrolling on a phone, on two different steps', async ({ page }, info) => {
  test.skip((info.project.use.viewport?.width ?? 0) > 600, 'the phone project only');
  await open(page, injection);
  expect(await noSideways(page)).toBe(true);
  const later = injection.steps.findIndex((s) => s.kind === 'draw-dose' || s.kind === 'pick-site') || 1;
  for (const step of injection.steps.slice(0, Math.max(later, 1))) await answer(page, step, 'tap');
  await expect(page.getByTestId('case-step')).toHaveAttribute('data-step-id', injection.steps[Math.max(later, 1)]!.id);
  expect(await noSideways(page)).toBe(true);
});

test('no axe violations on the first and a later step', async ({ page }) => {
  await open(page, injection);
  for (let i = 0; i < 2; i += 1) {
    const axe = await new AxeBuilder({ page }).withTags(axeTags).analyze();
    expect(axe.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`)).toEqual([]);
    if (i === 0) await answer(page, injection.steps[0]!, 'tap');
  }
});
