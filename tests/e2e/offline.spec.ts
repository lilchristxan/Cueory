import { createServer, request as forward } from 'node:http';
import type { Socket } from 'node:net';
import { expect, test, type Page } from '@playwright/test';
import { markGameRulesSeen } from './clock';

test.beforeEach(async ({ page }) => { await markGameRulesSeen(page); });

// The offline service worker (ROADMAP Task 5). Every other test runs with service workers blocked (playwright.config.ts),
// because a worker answers requests before a test's page.route() would see them.
test.use({ serviceWorkers: 'allow' });

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    try {
      localStorage.setItem('cueory-promo-seen', String(Date.now())); localStorage.setItem('cueory-signup-popup-seen', String(Date.now()));
    } catch {
      // Storage is blocked: the panel never shows then anyway.
    }
  });
});

/** Every address the worker has kept, across its caches. */
const kept = (page: Page) =>
  page.evaluate(async () => {
    const urls: string[] = [];
    for (const name of await caches.keys()) {
      for (const request of await (await caches.open(name)).keys()) urls.push(new URL(request.url).pathname + new URL(request.url).search);
    }
    return urls;
  });

/** A same-origin, per-test proxy that can be closed to make the worker's actual network fetch fail. */
async function loopback(upstream: string) {
  const preview = new URL(upstream);
  const { hostname, port, host } = preview;
  if (preview.protocol !== 'http:' || (hostname !== 'localhost' && hostname !== '127.0.0.1')) {
    throw new Error('the offline fixture requires an HTTP loopback preview');
  }

  const sockets = new Set<Socket>();
  const server = createServer((request, response) => {
    const path = request.url;
    if (!path?.startsWith('/') || path.startsWith('//') || path.includes('\\')) {
      return response.writeHead(400).end();
    }
    // Only forward the origin-form path. The preview configuration owns the authority.
    const outgoing = forward({
      hostname,
      port,
      path,
      method: request.method,
      headers: { ...request.headers, host },
    }, (incoming) => {
      response.writeHead(incoming.statusCode ?? 502, incoming.headers);
      incoming.pipe(response);
    });
    outgoing.on('error', () => response.destroy());
    request.pipe(outgoing);
  });
  server.on('connection', (socket) => {
    sockets.add(socket);
    socket.once('close', () => sockets.delete(socket));
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('loopback proxy did not choose a TCP port');

  let stopped = false;
  return {
    origin: `http://127.0.0.1:${address.port}`,
    async stop() {
      if (stopped) return;
      stopped = true;
      const closed = new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
      for (const socket of sockets) socket.destroy();
      await closed;
    },
  };
}

/** One visit, no reload: the page saves itself and the files it loaded before the worker could (the first visit). */
async function visitLesson(page: Page, origin = '') {
  await page.goto(`${origin}/learn/study-skills`);
  await expect.poll(() => kept(page), { timeout: 15_000 }).toContain('/learn/study-skills');
}

test('the very first visit to a lesson is saved, so it opens again with no connection, styles included', async ({ page, context }) => {
  await visitLesson(page);
  // Every stylesheet the page links, not only the first one saved: going offline before the rest would leave it half styled.
  const styles = await page.locator('link[rel="stylesheet"]').evaluateAll((links) => links.map((link) => new URL((link as HTMLLinkElement).href).pathname));
  expect(styles.length).toBeGreaterThan(0);
  await expect.poll(async () => { const saved = await kept(page); return styles.filter((url) => !saved.includes(url)); }).toEqual([]);
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(page.locator('main')).toContainText('study');
  // The styles came back too: the page is not the browser's bare unstyled document.
  expect(await page.evaluate(() => document.styleSheets.length)).toBeGreaterThan(0);
  expect(await page.evaluate(() => getComputedStyle(document.body).display)).toBe('flex');
  await context.setOffline(false);
});

test('the registration is an external file, never an inline script', async ({ page }) => {
  await page.goto('/learn/study-skills');
  expect(await page.locator('script[src="/register-sw.js"]').count()).toBe(1);
  expect(await page.evaluate(() => [...document.scripts].filter((script) => !script.src && /serviceWorker/.test(script.textContent ?? '')).length)).toBe(0);
  const file = await page.request.get('/register-sw.js');
  expect(file.headers()['content-type']).toContain('javascript');
  expect(await file.text()).toContain('/sw.js');
});

test('the play pages are never kept, because today\'s puzzles are inside them', async ({ page }) => {
  await visitLesson(page);
  await page.goto('/play');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await page.reload();
  // Each game on its own page (2026-11-17): a game page is not kept either.
  await page.goto('/play/pillo');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await page.reload();
  await page.waitForTimeout(500);
  const urls = await kept(page);
  expect(urls.filter((url) => url.startsWith('/play'))).toEqual([]);
});

test('it keeps only pages and built files from this site, never a query string or a private page', async ({ page }) => {
  await visitLesson(page);
  await page.evaluate(async () => {
    for (const path of ['/learn/study-skills?token=abc', '/learn/study-skills?x=1', '/profile', '/start', '/admin']) {
      await fetch(path).catch(() => undefined);
    }
  });
  const urls = await kept(page);
  expect(urls).toContain('/learn/study-skills');
  expect(urls.some((url) => url.startsWith('/_astro/'))).toBe(true);
  for (const url of urls) {
    expect(url, url).not.toContain('?');
    expect(url, url).toMatch(/^\/($|learn\/|_astro\/|brand\/|fonts\/)/);
    if (url.startsWith('/learn/')) expect(url, url).not.toContain('.');
    else if (url !== '/') expect(url, url).toMatch(/\.(js|css|woff2?|svg|png|jpe?g|webp|avif|gif|ico)$/);
  }
  expect(await page.evaluate(() => caches.keys())).toEqual([expect.stringMatching(/^cueory-offline-[A-Za-z0-9-]+$/)]);
});

test('a page that was never visited fails when its worker cannot reach the same-origin transport', async ({ page, baseURL }) => {
  if (!baseURL) throw new Error('the local preview base URL is required');
  const proxy = await loopback(baseURL);
  try {
    await visitLesson(page, proxy.origin);
    expect(await page.evaluate(() => window.isSecureContext)).toBe(true);
    await expect.poll(() => page.evaluate(() => navigator.serviceWorker.controller?.scriptURL ?? null)).not.toBeNull();
    expect(await kept(page)).not.toContain('/learn/study-skills/matching');

    await proxy.stop();
    await page.reload();
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(page.locator('main')).toContainText('study');

    const failed = await page.evaluate(() => fetch('/learn/study-skills/matching').then(() => false, () => true));
    expect(failed).toBe(true);
  } finally {
    await proxy.stop();
  }
});

test('the privacy page says pages may be kept on the device', async ({ page }) => {
  await page.goto('/privacy');
  const paragraph = page.locator('p', { hasText: 'reopen them offline' });
  await expect(paragraph).toContainText('copies of the homepage, lessons you visit and site files');
  await expect(paragraph).toContainText('offline cache excludes daily games');
  await expect(paragraph).not.toContainText('lessons, daily games');
});
