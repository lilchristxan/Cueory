import { describe, expect, it } from 'vitest';
import {
  ANATOMY_BOOKMARKS_STORAGE_KEY, MAX_BOOKMARKS, bookmarkCount, bookmarkedIds, isBookmarked, learnPool, loadBookmarks, toggleBookmark,
} from '../../src/islands/anatomybookmarks';
import type { KeyValueStorage } from '../../src/scripts/storage';

function memory(initial: Record<string, string> = {}): KeyValueStorage & { data: Map<string, string> } {
  const data = new Map(Object.entries(initial));
  return { data, getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v), removeItem: (k) => void data.delete(k) };
}

describe('anatomy bookmarks', () => {
  it('toggles on and off and saves each change', () => {
    const storage = memory();
    let marks = loadBookmarks(storage);
    marks = toggleBookmark(marks, 'heart', 'a', storage);
    expect(isBookmarked(marks, 'heart', 'a')).toBe(true);
    expect(JSON.parse(storage.data.get(ANATOMY_BOOKMARKS_STORAGE_KEY)!)).toEqual({ heart: ['a'] });
    expect(isBookmarked(loadBookmarks(storage), 'heart', 'a')).toBe(true);
    marks = toggleBookmark(marks, 'heart', 'a', storage);
    expect(isBookmarked(marks, 'heart', 'a')).toBe(false);
    expect(storage.data.has(ANATOMY_BOOKMARKS_STORAGE_KEY)).toBe(false);
  });

  it('keeps systems apart and does not change the map it was given', () => {
    const storage = memory();
    const first = toggleBookmark(loadBookmarks(storage), 'heart', 'a', storage);
    const second = toggleBookmark(first, 'lungs', 'a', storage);
    expect(isBookmarked(first, 'lungs', 'a')).toBe(false);
    expect(bookmarkedIds(second, 'lungs')).toEqual(['a']);
    expect(bookmarkCount(second)).toBe(2);
  });

  it('ignores damaged or foreign storage and works without storage', () => {
    for (const raw of ['not json', '[]', '"x"', '{"heart":"a"}', '{"heart":[1,null,""]}']) {
      expect(bookmarkCount(loadBookmarks(memory({ [ANATOMY_BOOKMARKS_STORAGE_KEY]: raw })))).toBe(0);
    }
    const marks = toggleBookmark(loadBookmarks(undefined), 'heart', 'a', undefined);
    expect(isBookmarked(marks, 'heart', 'a')).toBe(true);
    const throwing: KeyValueStorage = { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('full'); }, removeItem: () => undefined };
    expect(bookmarkCount(loadBookmarks(throwing))).toBe(0);
    expect(isBookmarked(toggleBookmark(new Map(), 'heart', 'a', throwing), 'heart', 'a')).toBe(true);
  });

  it('stops adding past the limit', () => {
    let marks = loadBookmarks(undefined);
    for (let i = 0; i < MAX_BOOKMARKS + 5; i++) marks = toggleBookmark(marks, 's', `id${i}`, undefined);
    expect(bookmarkCount(marks)).toBe(MAX_BOOKMARKS);
  });

  it('limits learn to bookmarked parts only when there are some', () => {
    const marks = toggleBookmark(loadBookmarks(undefined), 'heart', 'b', undefined);
    expect(learnPool(['a', 'b', 'c'], marks, 'heart', true)).toEqual(['b']);
    expect(learnPool(['a', 'b', 'c'], marks, 'heart', false)).toEqual(['a', 'b', 'c']);
    expect(learnPool(['a', 'b', 'c'], marks, 'lungs', true)).toEqual(['a', 'b', 'c']);
    expect(learnPool(['a', 'c'], marks, 'heart', true)).toEqual(['a', 'c']);
  });
});
