import { expect, test } from '@playwright/test';
import { readdirSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import { settleProfileRedirect } from './built-pages';
import { markGameRulesSeen } from './clock';
import { undersizedTargets } from './tap-target-rules';

test.beforeEach(async ({ page }) => { await markGameRulesSeen(page); });

const dist = resolve('dist');

function builtPages(folder = dist): string[] {
  const routes: string[] = [];
  for (const entry of readdirSync(folder, { withFileTypes: true })) {
    if (entry.name === 'pagefind' || entry.name === '_astro') continue;
    const file = join(folder, entry.name);
    if (entry.isDirectory()) routes.push(...builtPages(file));
    else if (entry.isFile() && entry.name.endsWith('.html')) {
      const name = relative(dist, file).split(sep).join('/');
      if (name === '404.html') routes.push('/tap-targets-page-does-not-exist');
      else if (name === 'index.html') routes.push('/');
      else if (name.endsWith('/index.html')) routes.push(`/${name.slice(0, -'/index.html'.length)}`);
      else routes.push(`/${name.slice(0, -'.html'.length)}`);
    }
  }
  return routes;
}

const pages = [...new Set(builtPages())].sort();

test.describe('Task 209: main-content tap targets', () => {
  test('the build supplies routes to the sweep', () => {
    expect(pages.length).toBeGreaterThan(0);
  });

  for (const route of pages) {
    test(`${route} has usable button and link targets`, async ({ page }) => {
      const response = await page.goto(route);
      const expectedStatus = route === '/tap-targets-page-does-not-exist' ? 404 : 200;
      expect(response?.status(), `${route} should return HTTP ${expectedStatus}`).toBe(expectedStatus);
      await settleProfileRedirect(page, route);
      await page.waitForFunction(() => document.querySelectorAll('astro-island[ssr]').length === 0);
      await page.waitForLoadState('networkidle').catch(() => undefined);

      const smallTargets = await undersizedTargets(page, 'main a[href], main button');

      expect(smallTargets, `${route} has undersized main controls`).toEqual([]);
    });
  }
});
