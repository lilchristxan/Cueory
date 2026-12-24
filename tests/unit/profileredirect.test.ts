import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { describe, expect, it, vi } from 'vitest';
import { hasStoredSession, PROFILE_AUTH_STORAGE_KEY, PROFILE_SIGNIN_NEXT, redirectIfSignedOut } from '../../src/scripts/profileredirect';
import { parkModuleScripts } from '../../src/scripts/profilescripts';

describe('hasStoredSession', () => {
  it('accepts a Supabase session JSON with access_token', () => {
    expect(hasStoredSession(JSON.stringify({ access_token: 'tok-123' }))).toBe(true);
    expect(hasStoredSession(JSON.stringify({ currentSession: { access_token: 'tok-456' } }))).toBe(true);
  });

  it('rejects null, empty, invalid JSON, or missing token', () => {
    for (const raw of [null, '', 'not-json', '{}', JSON.stringify({ access_token: '' }), JSON.stringify({ user: {} })]) {
      expect(hasStoredSession(raw)).toBe(false);
    }
  });
});

describe('redirectIfSignedOut', () => {
  it('redirects to /signin?next=%2Fprofile when no session exists or storage throws', () => {
    const replace = vi.fn();
    expect(redirectIfSignedOut({ getItem: () => null }, { replace })).toBe(true);
    expect(replace).toHaveBeenCalledWith(PROFILE_SIGNIN_NEXT);

    const replaceOnError = vi.fn();
    expect(redirectIfSignedOut({ getItem: () => { throw new Error('blocked'); } }, { replace: replaceOnError })).toBe(true);
    expect(replaceOnError).toHaveBeenCalledWith(PROFILE_SIGNIN_NEXT);
  });

  it('does not redirect when a stored session exists', () => {
    const replace = vi.fn();
    const storage = { getItem: (key: string) => (key === PROFILE_AUTH_STORAGE_KEY ? JSON.stringify({ access_token: 'tok' }) : null) };
    expect(redirectIfSignedOut(storage, { replace })).toBe(false);
    expect(replace).not.toHaveBeenCalled();
  });

  it('builds /profile-redirect.js as a head script loaded before island chunks', () => {
    const html = readFileSync(new URL('../../dist/profile.html', import.meta.url), 'utf8');
    const head = html.slice(0, html.indexOf('</head>'));
    expect(head).toContain('<script src="/profile-redirect.js"></script>');
    const script = readFileSync(new URL('../../dist/profile-redirect.js', import.meta.url), 'utf8');

    const replaceSignedOut = vi.fn();
    vm.runInNewContext(script, {
      window: { localStorage: { getItem: () => null }, location: { replace: replaceSignedOut } },
    });
    expect(replaceSignedOut).toHaveBeenCalledWith(PROFILE_SIGNIN_NEXT);

    const replaceSignedIn = vi.fn();
    vm.runInNewContext(script, {
      window: {
        localStorage: { getItem: (k: string) => (k === PROFILE_AUTH_STORAGE_KEY ? JSON.stringify({ access_token: 'tok' }) : null) },
        location: { replace: replaceSignedIn },
      },
    });
    expect(replaceSignedIn).not.toHaveBeenCalled();
  });
});

describe('parked script files', () => {
  it('leaves no script file for a browser to read ahead and fetch, and keeps inline scripts as they were', () => {
    const html = '<script type="module">a()</script><script type="module" src="/_astro/a.js"></script><script src="/register-sw.js" defer></script>';
    expect(parkModuleScripts(html)).toBe(
      '<script type="module">a()</script><script type="text/plain" data-module-src="/_astro/a.js"></script><script src="/register-sw.js" defer></script>',
    );
  });

  it('stops the build when a script file is written another way', () => {
    expect(() => parkModuleScripts('<script defer src="/_astro/a.js"></script>')).toThrow(/profile/);
  });

  it('is applied to the built page', () => {
    const html = readFileSync(new URL('../../dist/profile.html', import.meta.url), 'utf8');
    expect(html).toContain('data-module-src="/_astro/');
    expect(html).not.toMatch(/<script\b[^>]*\ssrc="\/_astro\//);
  });
});
