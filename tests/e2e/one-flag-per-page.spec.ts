import { expect, test, type Page } from '@playwright/test';

/**
 * Exactly one page-level "flag or comment" in every state of the pages that hold question boxes: the footer's. The box
 * adds none (BoxFlagContext in QuestionParts.tsx), so a failed, empty or finished page is never left without a flag
 * and a ready page never has two.
 */
const route = '/learn/study-skills/questions';
const dataRoute = '**/learn/study-skills/questions/study-skills-01.json';
const samples = {
  status: 'sample',
  items: [{
    id: 'sample-one', status: 'sample', type: 'single', stem: '[sample question 1]',
    choices: [{ id: 'a', text: '[sample choice A]' }, { id: 'b', text: '[sample choice B]' }],
    key: ['a'], rationales: { a: '[ra]', b: '[rb]' },
  }],
};

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    try { localStorage.setItem('cueory-promo-seen', String(Date.now())); localStorage.setItem('cueory-signup-popup-seen', String(Date.now())); } catch { /* blocked storage */ }
  });
});

const flags = (page: Page) => page.getByRole('button', { name: 'flag or comment', exact: true });
const footerFlag = (page: Page) => page.locator('#footer-flag');

test('sample questions: one flag when failed, empty and ready', async ({ page }) => {
  await page.route(dataRoute, (r) => r.fulfill({ status: 503, contentType: 'application/json', body: '{}' }));
  await page.goto(route);
  await expect(page.getByTestId('sample-questions-failed')).toBeVisible();
  await expect(footerFlag(page)).toHaveCount(1);
  await expect(flags(page)).toHaveCount(1);

  await page.unroute(dataRoute);
  await page.route(dataRoute, (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ status: 'sample', items: [] }) }));
  await page.goto(route);
  await expect(page.getByTestId('sample-questions-empty')).toBeVisible();
  await expect(footerFlag(page)).toHaveCount(1);
  await expect(flags(page)).toHaveCount(1);

  await page.unroute(dataRoute);
  await page.route(dataRoute, (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(samples) }));
  await page.goto(route);
  await expect(page.getByText('question 1 of 1')).toBeVisible();
  await expect(footerFlag(page)).toHaveCount(1);
  await expect(page.getByTestId('question-actions').getByRole('button', { name: /flag/ })).toHaveCount(0);
  await expect(flags(page)).toHaveCount(1);
});

test('fill-in: one flag while working and on the completion summary', async ({ page }) => {
  await page.goto('/learn/study-skills/fill-in');
  const board = page.getByTestId('fill-in');
  await board.getByRole('button', { name: 'type instead' }).click();
  await expect(footerFlag(page)).toHaveCount(1);
  await expect(flags(page)).toHaveCount(1);
  const input = board.getByRole('textbox', { name: 'the missing word' });
  for (const word of ['honey', 'days', 'pencil', 'umbrella']) {
    await input.fill(word);
    await input.press('Enter');
    await board.getByRole('button', { name: 'next' }).click();
  }
  await expect(board.getByText('all 4 recalled in 1 round.')).toBeVisible();
  await expect(footerFlag(page)).toHaveCount(1);
  await expect(flags(page)).toHaveCount(1);
});
