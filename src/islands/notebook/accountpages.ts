import { hasContent, untitled, type NotebookPage } from './pages';

/**
 * How the pages kept with the account meet the pages open in this tab. Plain functions over a list, so they are unit
 * tested. Downloaded with the account notebook (accountnotebook.ts), for a signed-in student only.
 */
/**
 * The pages kept with the account, then any page written in this tab before they arrived that is not among them (a blank
 * page the tab opened with is left out). A page under a kept local page comes with it.
 */
export function mergeStored(local: readonly NotebookPage[], stored: readonly NotebookPage[]): NotebookPage[] {
  if (stored.length === 0) return [...local];
  const storedIds = new Set(stored.map((page) => page.id));
  const fresh = local.filter((page) => !storedIds.has(page.id));
  const keep = new Set(fresh.filter(hasContent).map((page) => page.id));
  for (const page of fresh) if (page.parentId && keep.has(page.id)) keep.add(page.parentId);
  return [...stored, ...fresh.filter((page) => keep.has(page.id))];
}

/** The pages, without any deleted for good (and without the pages that sat under one). */
export function withoutDeleted(pages: readonly NotebookPage[], deleted: ReadonlySet<string>): NotebookPage[] {
  if (deleted.size === 0) return [...pages];
  return pages.filter((page) => !deleted.has(page.id) && !(page.parentId !== null && deleted.has(page.parentId)));
}

/** A save refused because the account holds a newer version of the page, or no longer holds it. */
export interface Conflict {
  /** The page both versions share. */
  id: string;
  /** The new page this tab's version becomes. */
  copyId: string;
  /** The account's version, or null when the page was deleted somewhere else. */
  account: NotebookPage | null;
  /** Where the copy goes when the account no longer holds the page: the page it sat under, if that is still there. */
  parentId: string | null;
}

/** "<title> (copy)", within the editor's 120 characters. */
export function copyTitle(title: string): string {
  return `${(title.trim() || untitled).slice(0, 113)} (copy)`;
}

/**
 * Keeps both versions: the account's stays under its page, and this tab's, as it is now, becomes a new page right after it.
 * When the account's page is gone, the pages under it here go under the copy.
 */
export function keepBoth(pages: readonly NotebookPage[], conflict: Conflict): NotebookPage[] {
  const { id, copyId, account } = conflict;
  return pages.flatMap((page) => {
    if (page.id !== id) return [!account && page.parentId === id ? { ...page, parentId: copyId } : page];
    const place = account ?? { courseId: page.courseId, parentId: conflict.parentId };
    const copy = { ...page, id: copyId, title: copyTitle(page.title), courseId: place.courseId, parentId: place.parentId };
    return account ? [account, copy] : [copy];
  });
}
