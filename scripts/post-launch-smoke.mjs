#!/usr/bin/env node
/**
 * Manual post-launch smoke. This is deliberately not wired into CI: run it
 * against the live deployment after Christian merges the approved release.
 *
 *   LIVE_BASE_URL=https://cueory.app node scripts/post-launch-smoke.mjs
 *
 * The harness only navigates and inspects pages. It does not click controls,
 * submit forms, write storage, solve a game, or create an account. Page scripts
 * and ordinary subresource requests still run in the disposable browser context.
 */
import { chromium, request } from '@playwright/test';
import { requireLiveBase, assertLiveUrl, urlFor, checkPermissionsPolicy, guardDocumentRequest, checkRouteMarkers, probeUnknownRoute } from './post-launch-smoke-guard.mjs';

requireLiveBase(process.env.LIVE_BASE_URL);

const routes = [
  { path: '/', label: 'home', expected: 'page', markers: ['#hero-heading'] },
  { path: '/play', label: 'daily games', expected: 'page', markers: ['h1', '[data-testid="play-status"]'] },
  { path: '/play/wordpill', label: 'wordpill', expected: 'page', markers: ['[data-testid="vialo"]'] },
  { path: '/play/sudoku', label: 'sudoku', expected: 'page', markers: ['[data-testid="sudoku"]'] },
  { path: '/play/piccline', label: 'piccline', expected: 'page', markers: ['[data-testid="suture"]'] },
  { path: '/play/crossword', label: 'crossword', expected: 'coming-soon', markers: ['[data-testid="crossword-soon"]'] },
  { path: '/play/tachyyy', label: 'tachyyy', expected: 'coming-soon', markers: ['[data-testid="stat-soon"]'] },
  { path: '/privacy', label: 'privacy', expected: 'page', markers: [], heading: 'privacy, in plain language' },
];

const requiredHeaders = [
  'content-security-policy',
  'strict-transport-security',
  'x-content-type-options',
  'referrer-policy',
  'permissions-policy',
  'x-frame-options',
  'cross-origin-opener-policy',
];

function checkHeaders(headers, label) {
  const missing = requiredHeaders.filter((name) => !headers[name]);
  if (missing.length) throw new Error(`${label}: missing security headers: ${missing.join(', ')}`);
  if (headers['strict-transport-security'].toLowerCase() !== 'max-age=31536000; includesubdomains') throw new Error(`${label}: unexpected Strict-Transport-Security`);
  if (headers['x-frame-options'].toLowerCase() !== 'deny') throw new Error(`${label}: X-Frame-Options must be DENY`);
  if (headers['x-content-type-options'].toLowerCase() !== 'nosniff') throw new Error(`${label}: X-Content-Type-Options must be nosniff`);
  if (headers['referrer-policy'].toLowerCase() !== 'strict-origin-when-cross-origin') throw new Error(`${label}: unexpected Referrer-Policy`);
  if (headers['cross-origin-opener-policy'].toLowerCase() !== 'same-origin') throw new Error(`${label}: Cross-Origin-Opener-Policy must be same-origin`);
  checkPermissionsPolicy(headers['permissions-policy'], label);
  const csp = headers['content-security-policy'];
  const directives = new Map();
  for (const segment of csp.split(';')) {
    const tokens = segment.trim().split(/\s+/).filter(Boolean);
    if (!tokens.length) continue;
    const name = tokens.shift().toLowerCase();
    if (directives.has(name)) throw new Error(`${label}: CSP repeats ${name}`);
    directives.set(name, tokens);
  }
  const exact = (name, sources) => {
    const actual = directives.get(name);
    if (!actual || actual.length !== sources.length || actual.some((source, index) => source !== sources[index])) {
      throw new Error(`${label}: CSP ${name} must be exactly ${sources.join(' ')}`);
    }
  };
  exact('frame-ancestors', ["'none'"]);
  exact('object-src', ["'none'"]);
  exact('frame-src', ['https://www.youtube-nocookie.com']);
  const scriptSources = directives.get('script-src');
  if (!scriptSources?.length) throw new Error(`${label}: CSP script-src is missing or empty`);
  if ([...directives.values()].flat().some((source) => /^'unsafe-(?:inline|eval)'$/i.test(source))) {
    throw new Error(`${label}: CSP contains unsafe-inline or unsafe-eval`);
  }
}

async function inspectViewport(browser, viewport, deviceLabel) {
  const context = await browser.newContext({ viewport, serviceWorkers: 'block' });
  const failures = [];
  try {
    await context.route('**/*', (route) => guardDocumentRequest(route, failures));
    const page = await context.newPage();
    page.on('console', (message) => { if (message.type() === 'error') failures.push(`${deviceLabel}: console error: ${message.text()}`); });
    page.on('pageerror', (error) => failures.push(`${deviceLabel}: page error: ${error.message}`));

    for (const route of routes) {
      const response = await page.goto(urlFor(route.path), { waitUntil: 'domcontentloaded' });
      if (!response) throw new Error(`${deviceLabel} ${route.label}: no navigation response`);
      if (response.status() !== 200) throw new Error(`${deviceLabel} ${route.label}: expected HTTP 200, got ${response.status()}`);
      assertLiveUrl(response.url());
      if (response.url() !== urlFor(route.path)) throw new Error(`${deviceLabel} ${route.label}: response URL changed`);
      checkHeaders(response.headers(), `${deviceLabel} ${route.label}`);
      await checkRouteMarkers(page, route);
      assertLiveUrl(page.url());
      if (page.url() !== urlFor(route.path)) throw new Error(`${deviceLabel} ${route.label}: page URL changed`);
      if (failures.length) throw new Error(failures.join('\n'));
      console.log(`${deviceLabel}\t${route.path}\t${response.status()}\t${route.expected}`);
    }
  } catch (error) {
    if (failures.length) throw new Error(failures.join('\n'), { cause: error });
    throw error;
  } finally {
    await context.close();
  }
}

const browser = await chromium.launch();
try {
  const api = await request.newContext();
  try {
    await inspectViewport(browser, { width: 390, height: 844 }, 'phone');
    await inspectViewport(browser, { width: 1440, height: 900 }, 'desktop');
    const path = await probeUnknownRoute(api, checkHeaders);
    console.log(`unknown-route\t${path}\t404\t404`);
  } finally {
    await api.dispose();
  }
} finally {
  await browser.close();
}
