import { expect, test } from '@playwright/test';

// Read-aloud arrives as its own file after the question. A dropped connection, or a page left open across a deploy,
// can lose that file: the button is then left out, and the study screen around it must stay and keep working.
const surfaces = [
  { name: 'the question box', route: '/learn/study-skills/questions', content: 'question-surface', control: 'button', label: 'check' },
  { name: 'the organizer', route: '/learn/study-skills/organizer', content: 'organizer', control: 'heading', label: '' },
] as const;

for (const { name, route, content, control, label } of surfaces) {
  test(`${name} stays when the read-aloud file cannot load`, async ({ page }) => {
    let blocked = 0;
    await page.route(/\/_astro\/QuestionReadAloudButton[^/]*\.js/, (request) => {
      blocked += 1;
      return request.abort();
    });
    const crashes: string[] = [];
    page.on('pageerror', (error) => crashes.push(error.message));

    await page.goto(route);
    // Without this the test could pass because nothing was ever blocked.
    await expect.poll(() => blocked).toBeGreaterThan(0);
    // Give React time to render the failure before looking at what is left.
    await page.waitForLoadState('networkidle');

    const surface = page.getByTestId(content);
    await expect(surface).toBeVisible();
    await expect(label ? surface.getByRole(control, { name: label }) : surface.getByRole(control).first()).toBeVisible();
    await expect(page.getByTestId('read-aloud')).toHaveCount(0);
    expect(crashes).toEqual([]);
  });
}
