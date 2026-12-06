import { describe, expect, it } from 'vitest';
import { FLAG_PAGE_URL_MAX, FLAG_PAGE_URL_PATTERN, flagPageUrl, pageUrlMatchesPage, safeAnchor } from '../../src/islands/flagpageurl';

describe('flagPageUrl: the exact page, without anything private', () => {
  it('keeps origin, path and a plain section anchor', () => {
    expect(flagPageUrl('https://cueory.app/learn/study-skills/cards')).toBe('https://cueory.app/learn/study-skills/cards');
    expect(flagPageUrl('https://cueory.app/privacy#your-information')).toBe('https://cueory.app/privacy#your-information');
    expect(flagPageUrl('http://localhost:4321/')).toBe('http://localhost:4321/');
    expect(flagPageUrl('https://staging.example.workers.dev')).toBe('https://staging.example.workers.dev/');
  });

  it('drops the query string, including sign-in parameters', () => {
    expect(flagPageUrl('https://cueory.app/signin?code=abc123&state=xyz')).toBe('https://cueory.app/signin');
    expect(flagPageUrl('https://cueory.app/learn/x?utm_source=mail&email=a@b.co#top')).toBe('https://cueory.app/learn/x#top');
  });

  it('drops a fragment that carries Supabase magic-link or OAuth data', () => {
    const fragments = [
      '#access_token=eyJabc&refresh_token=r1&expires_in=3600&token_type=bearer&type=magiclink',
      '#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid',
      '#code=pkce-code',
      '#access_token',
      '#refresh_token',
      '#provider_token=ya29.x',
      '#error_description',
      '#state',
    ];
    for (const fragment of fragments) {
      expect(flagPageUrl(`https://cueory.app/auth/callback${fragment}`)).toBe('https://cueory.app/auth/callback');
    }
  });

  it('drops anchors that are not plain section names', () => {
    expect(safeAnchor('#a=b')).toBe('');
    expect(safeAnchor('#a%20b')).toBe('');
    expect(safeAnchor('#')).toBe('');
    expect(safeAnchor('')).toBe('');
    expect(safeAnchor('#section-2')).toBe('#section-2');
    expect(safeAnchor('#' + ['eyJhbGciOiJIUzI1NiJ9', 'eyJzdWIiOiIxMjM0NTY3ODkw', 'SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV'].join('.'))).toBe('');
    expect(safeAnchor('#abcd.efgh.ijkl')).toBe('');
    expect(safeAnchor('#version-1.2')).toBe('#version-1.2');
    expect(safeAnchor('#' + 'a'.repeat(81))).toBe('');
  });

  it('removes user:password and the default port', () => {
    expect(flagPageUrl('https://user:secret@cueory.app:443/privacy')).toBe('https://cueory.app/privacy');
  });

  it('refuses anything that is not an http(s) address, or is too long', () => {
    for (const bad of ['javascript:alert(1)', 'data:text/html,hi', 'file:///etc/passwd', 'ftp://cueory.app/x', 'not a url', '', null, undefined, 42]) {
      expect(flagPageUrl(bad)).toBeNull();
    }
    expect(flagPageUrl(`https://cueory.app/${'a'.repeat(FLAG_PAGE_URL_MAX)}`)).toBeNull();
  });

  it('keeps every result inside the shape the database accepts', () => {
    for (const href of ['https://cueory.app/a%20b/c', 'https://cueory.app/a/b.html#x', 'https://cueory.app/a:b/c-d_e~f', 'http://127.0.0.1:8788/x']) {
      const result = flagPageUrl(href);
      expect(result).not.toBeNull();
      expect(result).toMatch(FLAG_PAGE_URL_PATTERN);
      expect(result).not.toMatch(/[?=]/);
    }
  });
});

describe('pageUrlMatchesPage: the address is this report\'s own page (the database checks the same)', () => {
  it('accepts the same path, with or without an anchor, a trailing slash or .html', () => {
    expect(pageUrlMatchesPage('https://cueory.app/learn/x#top', '/learn/x')).toBe(true);
    expect(pageUrlMatchesPage('https://cueory.app/learn/x', '/learn/x/')).toBe(true);
    expect(pageUrlMatchesPage('https://cueory.app/a', '/a.html')).toBe(true);
    expect(pageUrlMatchesPage('http://localhost:4321/', '/')).toBe(true);
  });
  it('refuses a different path, whatever the host', () => {
    expect(pageUrlMatchesPage('https://evil.example/other', '/learn/x')).toBe(false);
    expect(pageUrlMatchesPage('https://cueory.app/learn/y', '/learn/x')).toBe(false);
  });
});
