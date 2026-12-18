import { restorePage, type NotebookPage } from './pages';

/**
 * The Trash screen's selection and its two actions. Plain functions so they can be unit tested: the screen only holds the
 * set of selected ids and the confirm state, and calls these.
 */
export type SelectState = 'none' | 'some' | 'all';

/** Drop ids that are no longer in the Trash, so a stale selection never acts on a page that is gone. */
export function pruneSelection(selected: ReadonlySet<string>, trash: readonly NotebookPage[]): Set<string> {
  const ids = new Set(trash.map((page) => page.id));
  return new Set([...selected].filter((id) => ids.has(id)));
}

/** Choosing a trashed parent also chooses the trashed pages inside it, since restoring or deleting it takes them along. */
export function withChildren(selected: ReadonlySet<string>, trash: readonly NotebookPage[]): Set<string> {
  const next = new Set(selected);
  for (const page of trash) if (page.parentId !== null && selected.has(page.parentId)) next.add(page.id);
  return next;
}

export function toggleOne(selected: ReadonlySet<string>, id: string): Set<string> {
  const next = new Set(selected);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  return next;
}

export function selectState(selected: ReadonlySet<string>, trash: readonly NotebookPage[]): SelectState {
  const count = trash.filter((page) => selected.has(page.id)).length;
  if (count === 0) return 'none';
  return count === trash.length ? 'all' : 'some';
}

/** The Select all circle: everything when it is not all selected, otherwise nothing. */
export function toggleAll(selected: ReadonlySet<string>, trash: readonly NotebookPage[]): Set<string> {
  return selectState(selected, trash) === 'all' ? new Set() : new Set(trash.map((page) => page.id));
}

/** The pages an action reaches: the selected ones, or the whole Trash when none is selected. */
export function targetIds(selected: ReadonlySet<string>, trash: readonly NotebookPage[]): string[] {
  const chosen = trash.filter((page) => selected.has(page.id)).map((page) => page.id);
  return chosen.length > 0 ? chosen : trash.map((page) => page.id);
}

/** "Restore all" with nothing selected, "Restore 3" with a selection. */
export function actionLabel(verb: 'Restore' | 'Delete', selected: ReadonlySet<string>, trash: readonly NotebookPage[]): string {
  const chosen = trash.filter((page) => selected.has(page.id)).length;
  return chosen > 0 ? `${verb} ${chosen}` : `${verb} all`;
}

export function confirmTitle(count: number): string {
  return `Delete ${count} ${count === 1 ? 'page' : 'pages'} forever?`;
}

/** Bring the target pages back. A child whose parent stays in the Trash comes back top-level (restorePage's rule). */
export function restoreMany(pages: readonly NotebookPage[], ids: readonly string[]): NotebookPage[] {
  return ids.reduce<NotebookPage[]>((all, id) => restorePage(all, id), [...pages]);
}

/** Delete the target pages for good. Only pages that are in the Trash are ever removed; a trashed page's children go with it. */
export function deleteMany(pages: readonly NotebookPage[], ids: readonly string[]): NotebookPage[] {
  const gone = new Set(pages.filter((page) => page.trashed && ids.includes(page.id)).map((page) => page.id));
  return pages.filter((page) => !gone.has(page.id) && !(page.trashed && page.parentId !== null && gone.has(page.parentId)));
}
