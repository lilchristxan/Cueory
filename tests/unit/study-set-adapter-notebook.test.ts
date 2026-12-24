import { describe, expect, it } from 'vitest';
import { exportPagesJson, importMarkdown, importNotebookJson, type NotebookBackup } from '../../src/islands/notebook/io';
import { addPage, childrenOf, courses, topPagesOf, trashPage, type NotebookPage } from '../../src/islands/notebook/pages';
import { backupToSet, pagesToSet, setToBackup, setToPages } from '../../src/study-set/adapters/notebook';
import type { NoteItem, StudySet, TermItem } from '../../src/study-set/types';
import { validate } from '../../src/study-set/validate';

const now = '2026-12-18T17:00:00Z';
const info = { id: 'set-notebook-test', title: 'My notebook', now };
const viaFile = (set: StudySet): StudySet => JSON.parse(JSON.stringify(set)) as StudySet;
const paragraph = (text: string) => ({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] });
/** Headings, marks, lists, tasks, a quote and a divider: the blocks the notebook's own Markdown import makes. */
const rich = importMarkdown('# Kitchen\n\n## Tools\n\n- First **whisk**\n- Then *ladle*\n\n1. Wash\n2. Dry\n\n- [ ] Shop\n- [x] Cook\n\n> Taste it\n\n---').doc;

/** Written by the notebook's own export, as in notebook-io.test.ts. */
const written = (pages: NotebookPage[]): NotebookBackup => JSON.parse(exportPagesJson(pages, new Date('2026-12-06T00:00:00.000Z'))) as NotebookBackup;
const page = (id: string, courseId: string, more: Partial<NotebookPage> = {}): NotebookPage => ({ id, title: `Page ${id}`, courseId, parentId: null, trashed: false, doc: paragraph(id), ...more });
const backups: Array<[string, NotebookBackup]> = [
  ['the notebook-io fixture', written([
    { id: 'p1', title: 'Active', courseId: 'med-surg-1', parentId: null, trashed: false, doc: { type: 'doc', content: [{ type: 'paragraph' }] } },
    { id: 'p2', title: 'Trashed', courseId: 'fundamentals', parentId: null, trashed: true, doc: null },
  ])],
  ['a mixed-course backup', written([page('a', 'med-surg-1', { doc: rich }), page('b', 'anatomy-lab'), page('c', 'fundamentals', { doc: null }), page('d', 'med-surg-1', { title: ' Spaces kept ' })])],
  ['an empty backup', written([])],
];

describe('notebook backups', () => {
  it.each(backups)('%s goes through a study set and comes back as identical JSON', (_, backup) => {
    const set = backupToSet(backup, info);
    expect(validate(set)).toEqual([]);
    const result = setToBackup(viaFile(set));
    expect(JSON.stringify(result.backup, null, 2)).toBe(JSON.stringify(backup, null, 2));
    expect(result).toMatchObject({ trashed: [], flattened: [], skipped: [] });
  });
  it('carries a document the editor cannot open unchanged, and the validator names it', () => {
    // The notebook editor has no code block. An older backup can hold one, from before the Markdown import stopped making them.
    const doc = { type: 'doc' as const, content: [{ type: 'codeBlock', attrs: { language: 'ts' }, content: [{ type: 'text', text: 'const x = 1;' }] }] };
    const backup = written([page('a', 'fundamentals', { doc })]);
    const set = backupToSet(backup, info);
    expect(setToBackup(viaFile(set)).backup).toEqual(backup);
    expect(validate(set).map((problem) => `${problem.code} ${problem.path}`)).toEqual(['bad-value items[0].doc']);
  });
  it.each(['javascript:void(0)', ' Java\nScript:alert(1)', 'data:image/png;base64,AA', 'blob:https://example.org/1', 'vbscript:x', 7])('keeps the words of a link to %j and drops the link', (href) => {
    const linked = (address: unknown) => ({ type: 'text', text: 'Read this', marks: [{ type: 'bold' }, { type: 'link', attrs: { href: address } }] });
    const only = { type: 'text', text: 'alone', marks: [{ type: 'link', attrs: { href } }] };
    const doc = (...content: object[]) => ({ type: 'doc', content: [{ type: 'bulletList', content: [{ type: 'listItem', content: [{ type: 'paragraph', content }] }] }] });
    const pages = [page('a', 'fundamentals', { doc: doc(linked(href), linked('https://example.org/'), only) as NotebookPage['doc'] })];
    const before = structuredClone(pages);
    const kept = doc({ type: 'text', text: 'Read this', marks: [{ type: 'bold' }] }, linked('https://example.org/'), { type: 'text', text: 'alone' });
    for (const set of [pagesToSet(pages, info), backupToSet(written(pages), info)]) {
      expect((set.items[0] as NoteItem).doc).toStrictEqual(kept);
      expect(validate(set)).toEqual([]);
    }
    expect(pages).toStrictEqual(before);
  });
  it('converts a page nested far too deep without failing, and the validator refuses it', () => {
    let doc: object = { type: 'paragraph' };
    for (let n = 0; n < 20_000; n++) doc = { type: 'blockquote', content: [doc] };
    const set = pagesToSet([page('a', 'fundamentals', { doc: { type: 'doc', content: [doc] } }), page('b', 'fundamentals')], info);
    expect(set.items).toHaveLength(2);
    expect(validate(set).map((problem) => problem.path)).toEqual(['items[0].doc']);
  });
  it('makes one note for each page, in order, with new ids and no parent', () => {
    const set = backupToSet(backups[1]![1], info);
    expect(set.items.map((item) => [item.id, (item as NoteItem).courseId, (item as NoteItem).trashed, 'parentId' in item])).toEqual([
      ['note-1', 'med-surg-1', false, false], ['note-2', 'anatomy-lab', false, false], ['note-3', 'fundamentals', false, false], ['note-4', 'med-surg-1', false, false],
    ]);
    expect(set.ext).toEqual({ notebookBackup: { version: 1, exportedAt: '2026-12-06T00:00:00.000Z' } });
  });
  it('uses every course the notebook has in the mixed fixture', () => {
    expect(new Set(backups[1]![1].pages.map((entry) => entry.courseId))).toEqual(new Set(courses.map((course) => course.id)));
  });
  it('puts an unknown course and a missing title where the notebook import puts them', () => {
    const backup: NotebookBackup = { version: 1, exportedAt: now, pages: [{ title: ' ', courseId: 'pottery', doc: null }] };
    const set = backupToSet(backup, info);
    expect(validate(set)).toEqual([]);
    expect(setToBackup(set).backup.pages).toEqual(importNotebookJson(JSON.stringify(backup)));
  });
});

describe('the open notebook', () => {
  function notebook(): NotebookPage[] {
    const top = addPage([], { courseId: 'med-surg-1', title: 'Kitchen', doc: rich });
    const child = addPage(top.pages, { courseId: 'med-surg-1', parentId: top.page.id, title: 'Whisk', doc: paragraph('adds air') });
    const gone = addPage(child.pages, { courseId: 'anatomy-lab', title: 'Old', doc: null });
    const goneChild = addPage(gone.pages, { courseId: 'anatomy-lab', parentId: gone.page.id, title: 'Older' });
    return trashPage(goneChild.pages, gone.page.id);
  }
  it('comes back exactly: ids, order, course, parent, Trash and documents', () => {
    const pages = notebook();
    const before = structuredClone(pages);
    const set = pagesToSet(pages, info);
    expect(validate(set)).toEqual([]);
    expect(setToPages(viaFile(set))).toStrictEqual({ pages, skipped: [], withDetails: [] });
    expect(pages).toStrictEqual(before);
  });
  it('writes the same old backup as the notebook, and says what that file cannot hold', () => {
    const pages = notebook();
    const { backup, trashed, flattened } = setToBackup(pagesToSet(pages, info));
    expect(backup.pages).toEqual(written(pages).pages);
    expect(backup.exportedAt).toBe(now);
    expect(flattened).toEqual([pages[1]!.id]);
    expect(trashed).toEqual([pages[2]!.id, pages[3]!.id]);
  });
  it('sends the notes under a note in the Trash along with it', () => {
    const set = pagesToSet(notebook(), info);
    delete (set.items[3] as NoteItem).trashed;
    expect(validate(set)).toEqual([]);
    expect(setToPages(set).pages[3]!.trashed).toBe(true);
    expect(setToBackup(set).trashed).toHaveLength(2);
  });
  it('never loses a page whose parent is gone: it becomes a page of its own', () => {
    const pages = [page('a', 'fundamentals', { parentId: 'missing' }), page('b', 'fundamentals', { parentId: 'b' }), page('c', 'fundamentals'), page('d', 'fundamentals', { parentId: 'c' }), page('e', 'fundamentals', { parentId: 'd' })];
    const set = pagesToSet(pages, info);
    expect(validate(set)).toEqual([]);
    const back = setToPages(set).pages;
    expect(topPagesOf(back, 'fundamentals').map((entry) => entry.id)).toEqual(['a', 'b', 'c', 'e']);
    expect(childrenOf(back, 'c').map((entry) => entry.id)).toEqual(['d']);
  });
  it('gives a child the course of its parent', () => {
    const set = pagesToSet([page('a', 'med-surg-1'), page('b', 'fundamentals', { parentId: 'a' })], info);
    expect(validate(set)).toEqual([]);
    expect((set.items[1] as NoteItem).courseId).toBe('med-surg-1');
  });
});

describe('sets with more than notes', () => {
  it('names the other items, and the details a page has no place for', () => {
    const set = pagesToSet([page('a', 'fundamentals'), page('b', 'fundamentals', { trashed: true })], info);
    (set.items[0] as NoteItem).provenance = { path: '/learn/study-skills/', title: 'Study skills' };
    (set.items[1] as NoteItem).trashedAt = now;
    const card: TermItem = { id: 'card-1', kind: 'term', status: 'draft', tags: [], sourceIds: [], created: now, updated: now, front: 'whisk', back: 'adds air' };
    set.items.push(card);
    expect(validate(set)).toEqual([]);
    expect(setToPages(set)).toMatchObject({ skipped: ['card-1'], withDetails: ['a', 'b'] });
    expect(setToBackup(set).skipped).toEqual(['card-1']);
  });
});
