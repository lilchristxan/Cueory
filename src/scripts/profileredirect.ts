/**
 * Early redirect for signed-out /profile visitors. src/pages/profile.astro loads it in <head> via
 * /profile-redirect.js (external file, no inline script, so the CSP is untouched). If no stored Supabase session
 * exists in localStorage under `cueory-auth`, it replaces the location before body or island chunks start fetching.
 * ProfilePage.tsx keeps its own async session check as the backstop for expired sessions.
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
