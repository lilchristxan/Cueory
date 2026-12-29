import { randomUUID } from 'node:crypto';

export const LIVE_ORIGIN = 'https://cueory.app';

export function requireLiveBase(value) {
  if (value !== LIVE_ORIGIN) throw new Error('LIVE_BASE_URL must be exactly https://cueory.app.');
}

export function assertLiveUrl(value) {
  const url = new URL(value);
  if (url.origin !== LIVE_ORIGIN || url.username || url.password) throw new Error('document or probe left the live origin');
}

export function urlFor(path) {
  const url = new URL(path, `${LIVE_ORIGIN}/`).href;
  assertLiveUrl(url);
  return url;
}

const disabledFeatures = ['camera', 'microphone', 'geolocation', 'payment', 'usb', 'browsing-topics'];

export function checkPermissionsPolicy(policy, label) {
  const directives = new Map();
  for (const segment of policy.split(',')) {
    const match = /^\s*([a-z][a-z0-9-]*)\s*=\s*(.*?)\s*$/.exec(segment);
    if (!match || directives.has(match[1])) throw new Error(`${label}: malformed or repeated Permissions-Policy directive`);
    directives.set(match[1], match[2]);
  }
  for (const feature of disabledFeatures) {
    if (directives.get(feature) !== '()') throw new Error(`${label}: Permissions-Policy must disable ${feature}`);
  }
}

// Playwright routes only the first URL in an HTTP redirect chain. Fetch without following redirects,
// and never hand a redirect response to the browser. This smoke checks canonical addresses only.
// https://playwright.dev/docs/network#redirects
// https://playwright.dev/docs/api/class-route#route-fetch
export async function guardDocumentRequest(route, failures) {
  const request = route.request();
  if (!request.isNavigationRequest() && request.resourceType() !== 'document') return route.continue();
  try {
    assertLiveUrl(request.url());
    if (request.method() !== 'GET') throw new Error('non-GET document request refused');
    const response = await route.fetch({ maxRedirects: 0, maxRetries: 0 });
    assertLiveUrl(response.url());
    if (response.url() !== request.url()) throw new Error('document response URL changed');
    if (response.status() >= 300 && response.status() < 400) throw new Error('document redirect refused');
    await route.fulfill({ response });
  } catch (error) {
    failures.push(error instanceof Error ? error.message : 'document request failed');
    await route.abort();
  }
}

export async function checkRouteMarkers(page, route) {
  for (const marker of route.markers) await page.locator(marker).waitFor({ state: 'visible', timeout: 10000 });
  if (route.heading) await page.getByRole('heading', { name: route.heading, level: 1, exact: true }).waitFor({ state: 'visible', timeout: 10000 });
}

// A fresh path avoids reusing a cached 404. Do not follow redirects, even to another live URL.
export async function probeUnknownRoute(api, checkHeaders) {
  const path = `/post-launch-smoke-404-${randomUUID()}`;
  try {
    const response = await api.get(urlFor(path), { maxRedirects: 0, maxRetries: 0 });
    assertLiveUrl(response.url());
    if (response.url() !== urlFor(path)) throw new Error('response URL changed');
    if (response.status() !== 404) throw new Error(`expected HTTP 404, got ${response.status()}`);
    checkHeaders(response.headers(), path);
    return path;
  } catch (error) {
    throw new Error(`${path}: ${error instanceof Error ? error.message : 'probe failed'}`, { cause: error });
  }
}
