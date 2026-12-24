/**
 * /profile-redirect.js, external head script for /profile written when the site is built. No inline script is used,
 * so the CSP stays untouched. Redirects signed-out visitors to /signin?next=%2Fprofile before island chunks fetch.
 */
import type { APIRoute } from 'astro';
import profileredirect from '../scripts/profileredirect.ts?raw';
import { buildPlainScript } from '../scripts/swbuild';

const script = buildPlainScript([
  profileredirect,
  'if (!redirectIfSignedOut((function () { try { return window.localStorage; } catch { return null; } })(), window.location)) startParkedScripts(window.document);',
]);

export const GET: APIRoute = () =>
  new Response(script, { headers: { 'Content-Type': 'text/javascript; charset=utf-8' } });
