import { describe, it } from 'vitest';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { requireLiveBase, urlFor, checkPermissionsPolicy, guardDocumentRequest, checkRouteMarkers, probeUnknownRoute } from '../../scripts/post-launch-smoke-guard.mjs';

const origin = 'https://cueory.app';
const policy = 'camera=(), microphone=(), geolocation=(), payment=(), usb=(), browsing-topics=()';

function fakeRoute(url: string, status = 200, method = 'GET', document = true) {
  const sent: string[] = [];
  const redirect = 'https://preview.example.invalid/return-to-live';
  const actions: string[] = [];
  const response = { url: () => url, status: () => status, headers: () => ({ location: redirect }) };
  const route = {
    request: () => ({ url: () => url, method: () => method, isNavigationRequest: () => document, resourceType: () => document ? 'document' : 'script' }),
    fetch: async (options: { maxRedirects: number; maxRetries: number }) => {
      sent.push(url);
      if (status >= 300 && status < 400 && options.maxRedirects !== 0) {
        // A preview hop can return to live and fool a final-origin check.
        sent.push(redirect, url);
        return { ...response, status: () => 200 };
      }
      assert.equal(options.maxRedirects, 0);
      assert.equal(options.maxRetries, 0);
      return response;
    },
    fulfill: async ({ response: result }: { response: typeof response }) => {
      actions.push('fulfill');
      if (result.status() >= 300 && result.status() < 400) sent.push(redirect, url);
    },
    abort: async () => { actions.push('abort'); },
    continue: async () => { actions.push('continue'); },
  };
  return { route, sent, actions };
}

describe('manual post-launch smoke safeguards', () => {
  it('requires the exact live origin and rejects off-origin paths', () => {
    requireLiveBase(origin);
    for (const value of [undefined, `${origin}/`, `${origin}/privacy`, `${origin}?x=1`, 'https://preview.example.invalid', 'http://cueory.app']) assert.throws(() => requireLiveBase(value));
    assert.throws(() => urlFor('//preview.example.invalid/'));
    assert.throws(() => urlFor('https://test-user@cueory.app/'));
    assert.equal(urlFor('/privacy'), `${origin}/privacy`);
  });

  it('requires every disabled Permissions-Policy feature from the actual header contract', () => {
    const source = readFileSync(new URL('../../public/_headers', import.meta.url), 'utf8');
    const actual = source.match(/^\s*Permissions-Policy:\s*([^\n]+)$/m)?.[1];
    assert.equal(actual, policy);
    checkPermissionsPolicy(policy, 'test');
    checkPermissionsPolicy(policy.split(', ').reverse().join(', '), 'test');
    for (const feature of ['camera', 'microphone', 'geolocation', 'payment', 'usb', 'browsing-topics']) {
      assert.throws(() => checkPermissionsPolicy(policy.replace(`${feature}=()`, `${feature}=*`), 'test'), new RegExp(feature));
      assert.throws(() => checkPermissionsPolicy(policy.split(', ').filter((entry) => !entry.startsWith(`${feature}=`)).join(', '), 'test'), new RegExp(feature));
    }
    assert.throws(() => checkPermissionsPolicy(`${policy}, camera=*`, 'test'), /repeated/);
    assert.throws(() => checkPermissionsPolicy(`${policy}, broken`, 'test'), /malformed/);
  });

  it('blocks a direct preview document or non-GET document before any network fetch', async () => {
    for (const [url, method] of [['https://preview.example.invalid/', 'GET'], [`${origin}/privacy`, 'POST']]) {
      const f = fakeRoute(url!, 200, method);
      const failures: string[] = [];
      await guardDocumentRequest(f.route, failures);
      assert.deepEqual(f.sent, []);
      assert.deepEqual(f.actions, ['abort']);
      assert.equal(failures.length, 1);
    }
  });

  it('never exposes a redirect to the browser, including a preview hop that returns to live', async () => {
    for (const status of [301, 302, 303, 307, 308]) {
      const f = fakeRoute(`${origin}/privacy`, status);
      const failures: string[] = [];
      await guardDocumentRequest(f.route, failures);
      assert.deepEqual(f.sent, [`${origin}/privacy`]);
      assert.deepEqual(f.actions, ['abort']);
      assert.deepEqual(failures, ['document redirect refused']);
    }
  });

  it('fulfills a direct live document and leaves ordinary subresources alone', async () => {
    const good = fakeRoute(`${origin}/privacy`);
    const failures: string[] = [];
    await guardDocumentRequest(good.route, failures);
    assert.deepEqual(good.sent, [`${origin}/privacy`]);
    assert.deepEqual(good.actions, ['fulfill']);
    assert.deepEqual(failures, []);
    const asset = fakeRoute(`${origin}/asset.js`, 200, 'GET', false);
    await guardDocumentRequest(asset.route, failures);
    assert.deepEqual(asset.actions, ['continue']);
  });

  it('rejects an unexpected response URL even on the live origin', async () => {
    for (const responseUrl of [`${origin}/`, 'https://preview.example.invalid/']) {
      const f = fakeRoute(`${origin}/privacy`);
      const fetch = f.route.fetch;
      f.route.fetch = async (options) => ({ ...await fetch(options), url: () => responseUrl });
      const failures: string[] = [];
      await guardDocumentRequest(f.route, failures);
      assert.deepEqual(f.actions, ['abort']);
      assert.equal(failures.length, 1);
    }
  });

  it('does not accept an unrelated 200 page as the privacy page', async () => {
    function page(heading: string) {
      return {
        locator: () => ({ waitFor: async () => undefined }),
        getByRole: (role: string, options: { name: string; exact: boolean; level: number }) => ({ waitFor: async () => {
          assert.equal(role, 'heading');
          assert.equal(options.exact, true);
          assert.equal(options.level, 1);
          if (options.name !== heading) throw new Error('wrong heading');
        } }),
      };
    }
    const route = { markers: [], heading: 'privacy, in plain language' };
    await assert.rejects(checkRouteMarkers(page('home'), route), /wrong heading/);
    await checkRouteMarkers(page('privacy, in plain language'), route);
  });

  it('uses a new unknown path each run and does not follow a redirect', async () => {
    const paths: string[] = [];
    const api = { get: async (url: string, options: { maxRedirects: number; maxRetries: number }) => {
      paths.push(url);
      assert.equal(options.maxRedirects, 0);
      assert.equal(options.maxRetries, 0);
      return { url: () => url, status: () => 404, headers: () => ({}) };
    } };
    let checked = 0;
    const check = () => { checked++; };
    const first = await probeUnknownRoute(api, check);
    const second = await probeUnknownRoute(api, check);
    assert.match(first, /^\/post-launch-smoke-404-[0-9a-f-]{36}$/);
    assert.notEqual(first, second);
    assert.deepEqual(paths, [`${origin}${first}`, `${origin}${second}`]);
    assert.equal(checked, 2);
    for (const status of [302, 200]) {
      await assert.rejects(probeUnknownRoute({ get: async (url: string, options: { maxRedirects: number }) => {
        assert.equal(options.maxRedirects, 0);
        return { url: () => url, status: () => status, headers: () => ({ location: 'https://preview.example.invalid/' }) };
      } }, check), new RegExp(`got ${status}`));
    }
    await assert.rejects(probeUnknownRoute({ get: async () => { throw new Error('network failure'); } }, check), /\/post-launch-smoke-404-[0-9a-f-]{36}: network failure/);
    assert.equal(checked, 2);
  });
});
