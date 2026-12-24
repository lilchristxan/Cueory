/**
 * The notebook to and from a study set (docs/proposals/one-study-app.md, plan P4e and section 3.9). A page is a `note`
 * item. Two sources: the notebook's backup file, version 1, and its open pages, which also have a parent page and a Trash.
 *
 * No words are cut here. A link that could run code is dropped, because the validator refuses a file that has one. What the old backup file cannot hold is named in the result.
 */
import type { NotebookBackup } from '../../islands/notebook/io';
import { courses, untitled, type NotebookPage } from '../../islands/notebook/pages';
import type { NoteItem, StudyItem, StudySet } from '../types';

export interface NewSet {
  /** The set's own id, kept forever. */
  id: string;
  title: string;
  /** ISO 8601 UTC time. */
  now: string;
}

const isNote = (item: StudyItem): item is NoteItem => item.kind === 'note';
const record = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
/** A page in a course the notebook does not have goes to the first one, as the notebook's own import does. */
const knownCourse = (id: string): string => (courses.some((course) => course.id === id) ? id : courses[0]!.id);

/** Addresses that could run code or hold a page of their own, as the validator lists them. Browsers skip spaces and control characters. */
const unsafeLink = (href: unknown): boolean => href !== undefined && href !== null
  && (typeof href !== 'string' || /^(javascript|vbscript|data|blob|filesystem):/i.test(href.replace(/[\u0000-\u0020\u007F-\u00A0]/g, '')));
/** The same document, with the words of such a link kept and the link taken off. The editor already shows them without an address. Deeper than a set file may go, it is left as it is, for the validator to refuse. */
function safeLinks<T>(node: T, depth = 0): T {
  if (!record(node) || depth > 200) return node;
  const safe: Record<string, unknown> = { ...node };
  if (Array.isArray(node.marks)) {
    const marks = node.marks.filter((mark) => !(record(mark) && mark.type === 'link' && record(mark.attrs) && unsafeLink(mark.attrs.href)));
    if (marks.length === 0 && node.marks.length > 0) delete safe.marks;
    else safe.marks = marks;
  }
  if (Array.isArray(node.content)) safe.content = node.content.map((child) => safeLinks(child, depth + 1));
  return safe as T;
}

type PageText = Pick<NotebookPage, 'title' | 'courseId' | 'doc'>;

function noteItem(id: string, page: PageText, now: string, more: Pick<NoteItem, 'parentId' | 'trashed'>): NoteItem {
  return {
    id, kind: 'note', status: 'draft', tags: [], sourceIds: [], created: now, updated: now,
    title: page.title.trim() === '' ? untitled : page.title, doc: safeLinks(page.doc ?? null) as NoteItem['doc'], courseId: knownCourse(page.courseId), ...more,
  };
}

function setWith(items: NoteItem[], { id, title, now }: NewSet): StudySet {
  return {
    format: 'cueory-study-set', version: 1, id, title, description: '', language: 'en', created: now, updated: now,
    author: { name: '', origin: 'user' }, sample: false, scope: { course: '', module: '', objectives: [] }, tags: [],
    sources: [], assets: [], items,
  };
}

/* ---- the backup file, version 1 ---- */

/** One note for each page, in file order. The backup has no ids, so they are note-1, note-2 and so on. */
export function backupToSet(backup: NotebookBackup, info: NewSet): StudySet {
  return {
    ...setWith(backup.pages.map((page, index) => noteItem(`note-${index + 1}`, page, info.now, { trashed: false })), info),
    ext: { notebookBackup: { version: backup.version, exportedAt: backup.exportedAt } },
  };
}

export interface BackupExport {
  backup: NotebookBackup;
  /** Ids of notes in the Trash, which a backup leaves out. */
  trashed: string[];
  /** Ids of notes that sit under another note. The backup lists them as pages of their own. */
  flattened: string[];
  /** Ids of the items that are not notes. */
  skipped: string[];
}

export function setToBackup(set: StudySet): BackupExport {
  const { pages, skipped } = setToPages(set);
  const saved = set.ext?.notebookBackup;
  const live = pages.filter((page) => !page.trashed);
  return {
    backup: {
      version: 1, exportedAt: record(saved) && typeof saved.exportedAt === 'string' ? saved.exportedAt : set.updated,
      pages: live.map(({ title, courseId, doc }) => ({ title, courseId, doc })),
    },
    trashed: pages.filter((page) => page.trashed).map((page) => page.id),
    flattened: live.filter((page) => page.parentId !== null).map((page) => page.id),
    skipped,
  };
}

/* ---- the open notebook ---- */

export function pagesToSet(pages: readonly NotebookPage[], info: NewSet): StudySet {
  const byId = new Map(pages.map((page) => [page.id, page]));
  return setWith(pages.map((page) => {
    // A page whose parent is gone, or is itself under a page, becomes a page of its own: one level only.
    const parent = page.parentId === null ? undefined : byId.get(page.parentId);
    const under = parent && parent.parentId === null && parent.id !== page.id ? parent : undefined;
    return noteItem(page.id, { ...page, courseId: under?.courseId ?? page.courseId }, info.now, { ...(under ? { parentId: under.id } : {}), trashed: page.trashed });
  }), info);
}

export interface PagesView {
  pages: NotebookPage[];
  /** Ids of the items that are not notes. They stay in the set. */
  skipped: string[];
  /** Ids of notes that say where they were saved from, or when they went to the Trash. A page has no place for either. */
  withDetails: string[];
}

export function setToPages(set: StudySet): PagesView {
  const notes = set.items.filter(isNote);
  const trash = new Set(notes.filter((note) => note.trashed).map((note) => note.id));
  return {
    pages: notes.map((note) => ({
      id: note.id, title: note.title, courseId: note.courseId, parentId: note.parentId ?? null, doc: note.doc,
      // A page in the Trash takes the pages under it along, as the notebook does.
      trashed: trash.has(note.id) || (note.parentId !== undefined && trash.has(note.parentId)),
    })),
    skipped: set.items.filter((item) => !isNote(item)).map((item) => item.id),
    withDetails: notes.filter((note) => note.provenance !== undefined || note.trashedAt !== undefined).map((note) => note.id),
  };
}
