import { describe, expect, it } from 'vitest';
import { openNotebookStore } from '../../src/islands/notebook/notebookstore';
import {
  addPage, childrenOf, duplicatePage, hasContent, movePage, nextAfterTrash, renamePage, restorePage, searchPages, setDoc, topPagesOf, trail, trashPage, trashed,
  type NotebookPage,
} from '../../src/islands/notebook/pages';

const doc = (text: string) => ({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] });

function sample() {
  let pages: NotebookPage[] = [];
  const a = addPage(pages, { courseId: 'fundamentals', title: 'Week 1 notes' });
  pages = a.pages;
  const b = addPage(pages, { courseId: 'fundamentals', title: 'Lab vocabulary' });
  pages = b.pages;
  const c = addPage(pages, { courseId: 'fundamentals', parentId: b.page.id, title: 'Week 1 terms' });
  pages = c.pages;
  const d = addPage(pages, { courseId: 'med-surg-1', title: 'Unit 1 notes' });
  pages = d.pages;
  return { pages, a: a.page, b: b.page, c: c.page, d: d.page };
}

describe('notebook pages', () => {
  it('keeps one level of child pages', () => {
    const { pages, b, c } = sample();
    expect(c.parentId).toBe(b.id);
    expect(childrenOf(pages, b.id)).toEqual([c]);
    const deeper = addPage(pages, { courseId: 'fundamentals', parentId: c.id, title: 'Too deep' });
    expect(deeper.page.parentId).toBeNull();
    expect(topPagesOf(deeper.pages, 'fundamentals').map((page) => page.title)).toEqual(['Week 1 notes', 'Lab vocabulary', 'Too deep']);
  });

  it('puts a child in its parent course whatever course was asked for', () => {
    const { pages, d } = sample();
    expect(addPage(pages, { courseId: 'fundamentals', parentId: d.id }).page.courseId).toBe('med-surg-1');
  });

  it('builds the breadcrumb from the course, the parent and the page', () => {
    const { pages, a, c } = sample();
    expect(trail(pages, a.id).map((step) => step.label)).toEqual(['Fundamentals', 'Week 1 notes']);
    expect(trail(pages, c.id).map((step) => step.label)).toEqual(['Fundamentals', 'Lab vocabulary', 'Week 1 terms']);
    expect(trail(pages, 'missing')).toEqual([]);
  });

  it('renames and stores a page document', () => {
    const { pages, a } = sample();
    expect(renamePage(pages, a.id, 'Renamed').find((page) => page.id === a.id)?.title).toBe('Renamed');
    expect(setDoc(pages, a.id, doc('x')).find((page) => page.id === a.id)?.doc).toEqual(doc('x'));
  });

  it('duplicates a page next to the original with its own copy of the text', () => {
    const { pages, a } = sample();
    const withText = setDoc(pages, a.id, doc('hello'));
    const copy = duplicatePage(withText, a.id)!;
    expect(copy.page.title).toBe('Week 1 notes copy');
    expect(copy.page.id).not.toBe(a.id);
    expect(copy.pages.indexOf(copy.page)).toBe(copy.pages.findIndex((page) => page.id === a.id) + 1);
    expect(copy.page.doc).toEqual(doc('hello'));
    expect(copy.page.doc).not.toBe(withText.find((page) => page.id === a.id)!.doc);
    expect(duplicatePage(pages, 'missing')).toBeNull();
  });

  it('moves a page, with its children, to another course', () => {
    const { pages, b, c } = sample();
    const moved = movePage(pages, b.id, 'med-surg-1');
    expect(moved.find((page) => page.id === b.id)).toMatchObject({ courseId: 'med-surg-1', parentId: null });
    expect(moved.find((page) => page.id === c.id)).toMatchObject({ courseId: 'med-surg-1', parentId: b.id });
    const child = movePage(pages, c.id, 'med-surg-1');
    expect(child.find((page) => page.id === c.id)).toMatchObject({ courseId: 'med-surg-1', parentId: null });
    expect(movePage(pages, b.id, 'nonsense')).toEqual(pages);
  });

  it('sends a page and its children to the Trash and brings them back', () => {
    const { pages, b, c } = sample();
    const gone = trashPage(pages, b.id);
    expect(trashed(gone).map((page) => page.id).sort()).toEqual([b.id, c.id].sort());
    expect(topPagesOf(gone, 'fundamentals').map((page) => page.id)).not.toContain(b.id);
    const back = restorePage(gone, b.id);
    expect(trashed(back)).toEqual([]);
    expect(back.find((page) => page.id === c.id)?.parentId).toBe(b.id);
  });

  it('restores a child on its own as a top-level page while its parent is in the Trash', () => {
    const { pages, b, c } = sample();
    const gone = trashPage(pages, b.id);
    const back = restorePage(gone, c.id);
    expect(back.find((page) => page.id === c.id)).toMatchObject({ trashed: false, parentId: null });
    expect(back.find((page) => page.id === b.id)?.trashed).toBe(true);
  });

  it('picks the next page to open after one is trashed', () => {
    const { pages, a, b, d } = sample();
    expect(nextAfterTrash(trashPage(pages, a.id), a.id)?.id).toBe(b.id);
    const only = trashPage(trashPage(trashPage(pages, a.id), b.id), d.id);
    expect(nextAfterTrash(only, d.id)).toBeNull();
  });

  it('searches titles first, then page text, and skips the Trash', () => {
    const { pages, a, b, d } = sample();
    const withText = setDoc(setDoc(pages, d.id, doc('Lab vocabulary quiz Tuesday')), a.id, doc('nothing'));
    expect(searchPages(withText, 'lab').map((page) => page.id)).toEqual([b.id, d.id]);
    expect(searchPages(withText, '   ')).toEqual([]);
    expect(searchPages(trashPage(withText, b.id), 'lab').map((page) => page.id)).toEqual([d.id]);
  });

  it('knows whether a page holds anything worth warning about', () => {
    const { a } = sample();
    expect(hasContent({ ...a, title: 'Untitled', doc: null })).toBe(false);
    expect(hasContent({ ...a, title: 'Untitled', doc: { type: 'doc', content: [{ type: 'paragraph' }] } })).toBe(false);
    expect(hasContent({ ...a, title: 'Untitled', doc: doc('x') })).toBe(true);
    expect(hasContent({ ...a, title: 'Named', doc: null })).toBe(true);
  });
});

describe('notebook store seam', () => {
  it('keeps nothing for now', async () => {
    const notebookStore = openNotebookStore();
    expect(notebookStore.persists).toBe(false);
    expect(await notebookStore.loadPages()).toEqual([]);
    await expect(notebookStore.savePage({ id: 'x', title: 'x', courseId: 'fundamentals', parentId: null, doc: null, trashed: false })).resolves.toBeUndefined();
  });
});
