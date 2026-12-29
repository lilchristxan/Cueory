/**
 * Which sidebar sections (notebooks) and parent pages are folded. Plain functions over a set of folded keys, so the rules
 * can be unit tested. Held in the sidebar's state only: it lasts for the session and is never stored.
 */
export type Folded = ReadonlySet<string>;

export const sectionKey = (courseId: string) => `course:${courseId}`;
export const pageKey = (pageId: string) => `page:${pageId}`;

export const isOpen = (folded: Folded, key: string) => !folded.has(key);

export function toggleFold(folded: Folded, key: string): Set<string> {
  const next = new Set(folded);
  if (next.has(key)) next.delete(key);
  else next.add(key);
  return next;
}

/** Open the given keys (a page just made or opened inside a folded parent must be visible). Returns the same set when nothing changes. */
export function unfold(folded: Folded, keys: readonly string[]): Folded {
  if (!keys.some((key) => folded.has(key))) return folded;
  const next = new Set(folded);
  for (const key of keys) next.delete(key);
  return next;
}

/** The name a fold button carries: "Collapse Fundamentals" while open, "Expand Fundamentals" while folded. */
export function foldLabel(open: boolean, name: string): string {
  return `${open ? 'Collapse' : 'Expand'} ${name}`;
}
