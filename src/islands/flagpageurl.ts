/**
 * The exact page address a "Flag or comment" report is sent from (pure; no DOM access).
 *
 * The report records origin + path + a plain #section anchor, never a query string and never a fragment that could
 * hold sign-in data: Supabase magic-link and OAuth returns put access_token, refresh_token, code or error_description
 * in the fragment (or the query), and a report must never carry those. The same shape is enforced by the database
 * (flags_page_url_shape in 20261205090000_flag_page_context.sql), so keep the two patterns in step.
 */

import { FLAG_PAGE_URL_MAX, FLAG_PAGE_URL_PATTERN } from './flagshape';
export { FLAG_PAGE_URL_MAX, FLAG_PAGE_URL_PATTERN };

/** A plain section anchor: letters, digits and . _ : - only. Anything with "=", "&" or "%" is a parameter list, not an anchor. */
const PLAIN_ANCHOR = /^#[A-Za-z0-9][A-Za-z0-9_.:-]{0,79}$/;
/** Words that mean the fragment may be an auth return even when it has no "=" (a bare "#access_token", "#code"). */
const AUTH_WORDS = /token|secret|password|passcode|session|jwt|bearer|otp|error|^#(?:code|state|type|key|auth)$/i;

/** Three dotted base64url segments (a JWT) are never a section name, even though dots and dashes are plain characters. */
const JWT_LIKE = /^#[A-Za-z0-9_-]{4,}\.[A-Za-z0-9_-]{4,}\.[A-Za-z0-9_-]{4,}$/;

/** The anchor to keep, or '' when the fragment is empty, not a plain anchor, or could hold sign-in data. */
export function safeAnchor(hash: string): string {
  if (!PLAIN_ANCHOR.test(hash) || AUTH_WORDS.test(hash) || JWT_LIKE.test(hash)) return '';
  return hash;
}

/** A path with one trailing slash or ".html" ignored: the database compares the address's path with the report's page the same way. */
const plainPath = (path: string) => path.replace(/\.html$/, '').replace(/(.)\/$/, '$1');

/** True when the address's path (before any #anchor) is `page`. The database refuses an address that fails this. */
export function pageUrlMatchesPage(pageUrl: string, page: string): boolean {
  const path = /^https?:\/\/[^/]+(\/[^#]*)/.exec(pageUrl)?.[1] ?? '';
  return plainPath(path) === plainPath(page);
}

/**
 * origin + pathname + plain anchor for `href`, or null when it is not an http(s) address we can record.
 * Drops: the query string, user:password@, a fragment that is not a plain anchor.
 */
export function flagPageUrl(href: unknown): string | null {
  if (typeof href !== 'string' || href.length === 0 || href.length > 4_000) return null;
  let url: URL;
  try {
    url = new URL(href);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  const base = `${url.origin}${url.pathname}`;
  const withAnchor = `${base}${safeAnchor(url.hash)}`;
  for (const candidate of [withAnchor, base]) {
    if (candidate.length <= FLAG_PAGE_URL_MAX && FLAG_PAGE_URL_PATTERN.test(candidate)) return candidate;
  }
  return null;
}
