import type { JSONContent } from '@tiptap/core';

/**
 * The notebook's pages: which course a page sits in, its one level of child pages, and the Trash. Plain functions over a
 * list, so they are unit tested. A signed-in student's pages are kept with their account through notebookstore.ts.
 */
export interface Course {
  id: string;
  name: string;
}

/** The notebook that holds everything saved from the anatomy lab. */
export const LAB_COURSE_ID = 'anatomy-lab';

export const courses: readonly Course[] = [
  { id: 'fundamentals', name: 'Fundamentals' },
  { id: 'med-surg-1', name: 'Med-surg I' },
  { id: LAB_COURSE_ID, name: 'Saved from anatomy lab' },
];

export interface NotebookPage {
  id: string;
  title: string;
  courseId: string;
  /** The page this one sits under. Only a top-level page can have children: one level, no deeper. */
  parentId: string | null;
  doc: JSONContent | null;
  trashed: boolean;
}

export const untitled = 'Untitled';

/** A random UUID (version 4): the database keeps a page under the id the browser gave it. */
export function newId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  bytes[6] = (bytes[6]! & 0x0f) | 0x40;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export function courseName(id: string): string {
  return courses.find((course) => course.id === id)?.name ?? courses[0]!.name;
}

export function findPage(pages: readonly NotebookPage[], id: string | null): NotebookPage | undefined {
  return id ? pages.find((page) => page.id === id) : undefined;
}

export function childrenOf(pages: readonly NotebookPage[], id: string, includeTrashed = false): NotebookPage[] {
  return pages.filter((page) => page.parentId === id && (includeTrashed || !page.trashed));
}

export function topPagesOf(pages: readonly NotebookPage[], courseId: string): NotebookPage[] {
  return pages.filter((page) => page.courseId === courseId && page.parentId === null && !page.trashed);
}

export function trashed(pages: readonly NotebookPage[]): NotebookPage[] {
  return pages.filter((page) => page.trashed);
}

/** Course, then the parent page if any, then the page: the breadcrumb. */
export function trail(pages: readonly NotebookPage[], id: string): Array<{ label: string; pageId: string | null }> {
  const page = findPage(pages, id);
  if (!page) return [];
  const parent = findPage(pages, page.parentId);
  return [
    { label: courseName(page.courseId), pageId: null },
    ...(parent ? [{ label: parent.title || untitled, pageId: parent.id }] : []),
    { label: page.title || untitled, pageId: page.id },
  ];
}

export function addPage(pages: readonly NotebookPage[], input: { courseId: string; parentId?: string | null; title?: string; doc?: JSONContent | null }): { pages: NotebookPage[]; page: NotebookPage } {
  const parent = findPage(pages, input.parentId ?? null);
  // A child of a child lands next to its parent instead: one level only.
  const parentId = parent && parent.parentId === null ? parent.id : null;
  const page: NotebookPage = {
    id: newId(),
    title: input.title ?? untitled,
    courseId: parent && parentId ? parent.courseId : input.courseId,
    parentId,
    doc: input.doc ?? null,
    trashed: false,
  };
  return { pages: [...pages, page], page };
}

export function renamePage(pages: readonly NotebookPage[], id: string, title: string): NotebookPage[] {
  return pages.map((page) => (page.id === id ? { ...page, title } : page));
}

export function setDoc(pages: readonly NotebookPage[], id: string, doc: JSONContent): NotebookPage[] {
  return pages.map((page) => (page.id === id ? { ...page, doc } : page));
}

/** A copy right after the original, in the same place. Its child pages are not copied. */
export function duplicatePage(pages: readonly NotebookPage[], id: string): { pages: NotebookPage[]; page: NotebookPage } | null {
  const source = findPage(pages, id);
  if (!source) return null;
  const page: NotebookPage = { ...source, id: newId(), title: `${source.title || untitled} copy`, doc: source.doc ? structuredClone(source.doc) : null };
  const index = pages.findIndex((candidate) => candidate.id === id);
  const next = [...pages];
  next.splice(index + 1, 0, page);
  return { pages: next, page };
}

/** Move a page to a course. It becomes a top-level page there, and its child pages come with it. */
export function movePage(pages: readonly NotebookPage[], id: string, courseId: string): NotebookPage[] {
  if (!courses.some((course) => course.id === courseId)) return [...pages];
  return pages.map((page) => {
    if (page.id === id) return { ...page, courseId, parentId: null };
    if (page.parentId === id) return { ...page, courseId };
    return page;
  });
}

/** Send a page, and the pages under it, to the Trash. */
export function trashPage(pages: readonly NotebookPage[], id: string): NotebookPage[] {
  return pages.map((page) => (page.id === id || page.parentId === id ? { ...page, trashed: true } : page));
}

/** Bring a page back, with its pages. A child whose parent is still in the Trash comes back as a top-level page. */
export function restorePage(pages: readonly NotebookPage[], id: string): NotebookPage[] {
  const target = findPage(pages, id);
  if (!target) return [...pages];
  const parent = findPage(pages, target.parentId);
  const orphan = Boolean(parent?.trashed);
  return pages.map((page) => {
    if (page.id === id) return { ...page, trashed: false, parentId: orphan ? null : page.parentId };
    if (page.parentId === id) return { ...page, trashed: false };
    return page;
  });
}

/** The first page to open after the open one goes to the Trash, or null when none is left. */
export function nextAfterTrash(pages: readonly NotebookPage[], goneId: string): NotebookPage | null {
  const gone = findPage(pages, goneId);
  const live = pages.filter((page) => !page.trashed && page.id !== goneId);
  return live.find((page) => page.courseId === gone?.courseId) ?? live[0] ?? null;
}

function textOf(node: JSONContent | null | undefined): string {
  if (!node) return '';
  if (typeof node.text === 'string') return node.text;
  return (node.content ?? []).map(textOf).join(' ');
}

/** Pages whose title or text holds every word typed, best (title) matches first. */
export function searchPages(pages: readonly NotebookPage[], query: string): NotebookPage[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const live = pages.filter((page) => !page.trashed);
  const inTitle = live.filter((page) => words.every((word) => page.title.toLowerCase().includes(word)));
  const inText = live.filter((page) => !inTitle.includes(page) && words.every((word) => `${page.title} ${textOf(page.doc)}`.toLowerCase().includes(word)));
  return [...inTitle, ...inText];
}

/** Does the page hold any text, a picture or a divider yet? Used to warn before leaving with unsaved writing. */
export function hasContent(page: NotebookPage): boolean {
  const blocks = page.doc?.content ?? [];
  const written = blocks.some((block) => block.type !== 'paragraph' || textOf(block).trim() !== '');
  return written || (page.title !== untitled && page.title.trim() !== '');
}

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
