import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';

/**
 * Every question surface that has a scratch board shares ONE toolbar (BoardLayers.tsx > BoardToolbar.tsx), so a change to
 * it applies everywhere at once. This visits each surface and finds the new toolbar's closed pencil button, with no sign of
 * the old tools (marker, pencil, pointer).
 */
const practice = (JSON.parse(readFileSync('content/samples/math-practice.json', 'utf8')) as { pages: Array<{ module: string; activity: string }> }).pages;
const cases = (JSON.parse(readFileSync('content/samples/math-cases.json', 'utf8')) as { cases: Array<{ id: string; module: string }> }).cases;
const questionsData = '**/learn/study-skills/questions/study-skills-01.json';
const sample = {
  status: 'sample',
  items: [{ id: 'sample-one', status: 'sample', type: 'single', stem: '[sample question 1]', choices: [{ id: 'a', text: '[sample choice A]' }, { id: 'b', text: '[sample choice B]' }], key: ['a'], rationales: { a: '[ra]', b: '[rb]' } }],
};

const surfaces: Array<{ name: string; route: string; mock?: boolean }> = [
  { name: 'learn mode', route: '/learn/study-skills/learn-mode' },
  { name: 'questions', route: '/learn/study-skills/questions', mock: true },
  { name: 'fill-in', route: '/learn/study-skills/fill-in' },
  { name: 'math pre-test', route: '/learn/math/pretest' },
  { name: 'math case study', route: `/learn/math/${cases[0]!.module}/case/${cases[0]!.id}` },
  ...Array.from(new Map(practice.map((p) => [p.activity, p])).values()).map((p) => ({ name: `math practice, ${p.activity}`, route: `/learn/math/${p.module}/practice/${p.activity}` })),
];

for (const s of surfaces) {
  test(`${s.name}: the shared drawing toolbar is there, closed, and opens to the new tools`, async ({ page }) => {
    await page.addInitScript(() => {
      try {
        localStorage.setItem('cueory-promo-seen', String(Date.now()));
        localStorage.setItem('cueory-signup-popup-seen', String(Date.now()));
      } catch { /* optional storage */ }
    });
    if (s.mock) await page.route(questionsData, (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(sample) }));
    await page.goto(s.route);
    await expect(page.getByTestId('board-pad')).toBeAttached();
    // The board's layers load lazily; the wide button or the dock's button, whichever this screen shows.
    const opener = page.locator('[data-testid="tools-open"]:visible, [data-testid="tools-open-dock"]:visible').first();
    await expect(opener).toBeVisible();
    await expect(opener).toHaveAccessibleName('Open drawing tools');
    await expect(page.getByTestId('tools-bar')).toHaveCount(0);
    await opener.click();
    await expect(page.getByTestId('tools-bar').getByRole('group', { name: 'Tools' }).getByRole('button')).toHaveCount(5);
    await expect(page.getByRole('button', { name: /marker|pencil|pointer/i })).toHaveCount(0);
  });
}
