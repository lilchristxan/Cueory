/**
 * Early redirect for signed-out /profile visitors. src/pages/profile.astro loads it in <head> via
 * /profile-redirect.js (external file, no inline script, so the CSP is untouched). If no stored Supabase session
 * exists in localStorage under `cueory-auth`, it replaces the location before body or island chunks start fetching.
 * ProfilePage.tsx keeps its own async session check as the backstop for expired sessions.
 *
 * Safari and Firefox read ahead and fetch every `<script src>` they find in the HTML, even while this file is sending
 * the visitor away. So the build parks the page's script files (src/scripts/profilescripts.ts writes a `<template
 * data-module-src>` in place of each), and only a visitor with a stored session gets them, through startParkedScripts below.
 */
export const PROFILE_AUTH_STORAGE_KEY = 'cueory-auth';
export const PROFILE_SIGNIN_NEXT = '/signin?next=%2Fprofile';

export function hasStoredSession(raw: string | null): boolean {
  if (!raw) return false;
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown> | null;
    if (!parsed || typeof parsed !== 'object') return false;
    if (typeof parsed.access_token === 'string' && parsed.access_token.length > 0) return true;
    const nested = parsed.currentSession as Record<string, unknown> | undefined;
    return typeof nested?.access_token === 'string' && nested.access_token.length > 0;
  } catch {
    return false;
  }
}

export function redirectIfSignedOut(
  storage: Pick<Storage, 'getItem'> | null | undefined,
  location: Pick<Location, 'replace'>,
): boolean {
  let raw: string | null = null;
  try {
    raw = storage?.getItem(PROFILE_AUTH_STORAGE_KEY) ?? null;
  } catch {
    raw = null;
  }
  if (hasStoredSession(raw)) return false;
  location.replace(PROFILE_SIGNIN_NEXT);
  return true;
}

/** Puts each parked script file back as a real module script, in page order, once the whole page has been read. */
export function startParkedScripts(doc: Document | undefined): void {
  if (!doc) return;
  const start = () => {
    for (const parked of doc.querySelectorAll<HTMLTemplateElement>('template[data-module-src]')) {
      const script = doc.createElement('script');
      script.type = 'module';
      script.async = false;
      script.src = parked.dataset.moduleSrc ?? '';
      parked.replaceWith(script);
    }
  };
  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', start, { once: true });
  else start();
}
