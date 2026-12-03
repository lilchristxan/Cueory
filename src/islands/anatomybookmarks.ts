/**
 * Bookmarked anatomy structures: kept only in this browser (localStorage), never sent anywhere. A bookmark is a pair of
 * a body system's key and a source structure id. The lab can list the bookmarked parts of the open system and limit
 * "learn" to them. Storage may be missing or blocked: then nothing is remembered and nothing throws.
 */
import { browserStorage, type KeyValueStorage } from '../scripts/storage';

export const ANATOMY_BOOKMARKS_STORAGE_KEY = 'cueory-anatomy-bookmarks';

/** At most this many bookmarks are kept, so a stray loop can never fill the browser's storage. */
export const MAX_BOOKMARKS = 500;

export type Bookmarks = ReadonlyMap<string, ReadonlySet<string>>;

const EMPTY: Bookmarks = new Map();

export function loadBookmarks(storage: KeyValueStorage | undefined = browserStorage()): Bookmarks {
  if (!storage) return EMPTY;
  try {
    const raw = storage.getItem(ANATOMY_BOOKMARKS_STORAGE_KEY);
    if (!raw) return EMPTY;
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return EMPTY;
    const result = new Map<string, Set<string>>();
    let total = 0;
    for (const [system, ids] of Object.entries(parsed as Record<string, unknown>)) {
      if (!Array.isArray(ids)) continue;
      const kept = new Set<string>();
      for (const id of ids) {
        if (typeof id !== 'string' || id === '' || total >= MAX_BOOKMARKS) continue;
        kept.add(id);
        total += 1;
      }
      if (kept.size > 0) result.set(system, kept);
    }
    return result;
  } catch {
    return EMPTY;
  }
}

function saveBookmarks(bookmarks: Bookmarks, storage: KeyValueStorage | undefined): void {
  if (!storage) return;
  try {
    const out: Record<string, string[]> = {};
    for (const [system, ids] of bookmarks) if (ids.size > 0) out[system] = [...ids];
    if (Object.keys(out).length === 0) storage.removeItem(ANATOMY_BOOKMARKS_STORAGE_KEY);
    else storage.setItem(ANATOMY_BOOKMARKS_STORAGE_KEY, JSON.stringify(out));
  } catch {
    // Storage full or blocked: the bookmark lasts until the page closes.
  }
}

export function isBookmarked(bookmarks: Bookmarks, system: string, id: string): boolean {
  return bookmarks.get(system)?.has(id) ?? false;
}

export function bookmarkedIds(bookmarks: Bookmarks, system: string): string[] {
  return [...(bookmarks.get(system) ?? [])];
}

export function bookmarkCount(bookmarks: Bookmarks): number {
  let total = 0;
  for (const ids of bookmarks.values()) total += ids.size;
  return total;
}

/** Bookmarks with one structure added or taken off, saved; the old map is not changed. */
export function toggleBookmark(
  bookmarks: Bookmarks,
  system: string,
  id: string,
  storage: KeyValueStorage | undefined = browserStorage(),
): Bookmarks {
  const next = new Map<string, Set<string>>();
  for (const [key, ids] of bookmarks) next.set(key, new Set(ids));
  const ids = next.get(system) ?? new Set<string>();
  if (ids.has(id)) ids.delete(id);
  else if (bookmarkCount(bookmarks) < MAX_BOOKMARKS) ids.add(id);
  if (ids.size > 0) next.set(system, ids);
  else next.delete(system);
  saveBookmarks(next, storage);
  return next;
}

/** The structures a learn round covers: the bookmarked ones that exist in `available`, or all of `available` when none are bookmarked or none of them is available. */
export function learnPool(available: readonly string[], bookmarks: Bookmarks, system: string, onlyBookmarked: boolean): string[] {
  if (!onlyBookmarked) return [...available];
  const marked = bookmarks.get(system);
  if (!marked || marked.size === 0) return [...available];
  const only = available.filter((id) => marked.has(id));
  return only.length > 0 ? only : [...available];
}
