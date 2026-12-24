import { describe, expect, it } from 'vitest';
import { addPage, trashPage, trashed, type NotebookPage } from '../../src/islands/notebook/pages';
import {
  actionLabel, confirmTitle, deleteMany, pruneSelection, restoreMany, selectState, targetIds, toggleAll, toggleOne, withChildren,
} from '../../src/islands/notebook/trashselect';

function setup() {
  let pages: NotebookPage[] = [];
  const ids: string[] = [];
  for (const title of ['A', 'B', 'C', 'D']) {
    const made = addPage(pages, { courseId: 'fundamentals', title });
    pages = made.pages;
    ids.push(made.page.id);
  }
  for (const id of ids.slice(0, 3)) pages = trashPage(pages, id);
  return { pages, ids };
}

describe('trash selection', () => {
  it('selects and unselects one page', () => {
    const { pages, ids } = setup();
    const trash = trashed(pages);
    const one = toggleOne(new Set(), ids[0]);
    expect([...one]).toEqual([ids[0]]);
    expect(selectState(one, trash)).toBe('some');
    expect(selectState(toggleOne(one, ids[0]), trash)).toBe('none');
  });

  it('select all toggles, with a mixed state in between', () => {
    const { pages, ids } = setup();
    const trash = trashed(pages);
    expect(selectState(new Set(), trash)).toBe('none');
    const all = toggleAll(new Set([ids[0]]), trash);
    expect(selectState(all, trash)).toBe('all');
    expect(selectState(toggleAll(all, trash), trash)).toBe('none');
  });

  it('labels and targets: all with no selection, the selection otherwise', () => {
    const { pages, ids } = setup();
    const trash = trashed(pages);
    expect(actionLabel('Restore', new Set(), trash)).toBe('Restore all');
    expect(actionLabel('Delete', new Set(), trash)).toBe('Delete all');
    expect(targetIds(new Set(), trash)).toEqual(ids.slice(0, 3));
    const two = new Set([ids[0], ids[2]]);
    expect(actionLabel('Restore', two, trash)).toBe('Restore 2');
    expect(targetIds(two, trash)).toEqual([ids[0], ids[2]]);
  });

  it('ignores selected ids that left the Trash', () => {
    const { pages, ids } = setup();
    const trash = trashed(pages);
    expect([...pruneSelection(new Set([ids[0], ids[3], 'gone']), trash)]).toEqual([ids[0]]);
    expect(actionLabel('Delete', new Set([ids[3]]), trash)).toBe('Delete all');
  });

  it('restores the selected pages, or all of them', () => {
    const { pages, ids } = setup();
    const some = restoreMany(pages, [ids[1]]);
    expect(trashed(some).map((page) => page.id)).toEqual([ids[0], ids[2]]);
    expect(trashed(restoreMany(pages, targetIds(new Set(), trashed(pages))))).toEqual([]);
  });

  it('deletes only trashed pages for good, selected or all, and takes their children along', () => {
    const { pages, ids } = setup();
    const some = deleteMany(pages, [ids[0]]);
    expect(some.map((page) => page.id)).toEqual([ids[1], ids[2], ids[3]]);
    expect(deleteMany(pages, [ids[3]])).toHaveLength(4);
    expect(deleteMany(pages, targetIds(new Set(), trashed(pages))).map((page) => page.id)).toEqual([ids[3]]);
    const child = addPage(pages, { courseId: 'fundamentals', parentId: ids[3], title: 'child' });
    const trashedParent = trashPage(child.pages, ids[3]);
    expect(deleteMany(trashedParent, [ids[3]]).some((page) => page.id === child.page.id)).toBe(false);
  });

  it('words the confirm title', () => {
    expect(confirmTitle(1)).toBe('Delete 1 page forever?');
    expect(confirmTitle(3)).toBe('Delete 3 pages forever?');
  });

  it('choosing a trashed parent also chooses, counts and restores its trashed children', () => {
    let pages: NotebookPage[] = [];
    const parent = addPage(pages, { courseId: 'fundamentals', title: 'P' });
    pages = parent.pages;
    const kid = addPage(pages, { courseId: 'fundamentals', parentId: parent.page.id, title: 'K' });
    pages = trashPage(kid.pages, parent.page.id);
    const trash = trashed(pages);
    expect(trash).toHaveLength(2);
    const live = withChildren(new Set([parent.page.id]), trash);
    expect([...live].sort()).toEqual([parent.page.id, kid.page.id].sort());
    expect(selectState(live, trash)).toBe('all');
    expect(actionLabel('Delete', live, trash)).toBe('Delete 2');
    expect(confirmTitle(targetIds(live, trash).length)).toBe('Delete 2 pages forever?');
    expect(trashed(restoreMany(pages, targetIds(live, trash)))).toEqual([]);
    expect(deleteMany(pages, targetIds(live, trash))).toEqual([]);
  });
});
