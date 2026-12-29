import { courses, LAB_COURSE_ID, topPagesOf, type NotebookPage } from './pages';

/**
 * Where a saved clip goes when the student does not choose. Plain functions, so they are unit tested.
 * - Anatomy lab content goes to the "Saved from anatomy lab" notebook.
 * - Anything else goes to the notebook of the course being studied (Med-surg I under /learn/medsurg, otherwise Fundamentals).
 */
export interface Destination {
  courseId: string;
  /** An existing page, or 'new' for a new page in that notebook. */
  pageId: string | 'new';
}

export function isLabPath(pathname: string): boolean {
  return /^\/(?:preview\/)?anatomy(?:[/-]|$)/.test(pathname) || pathname.startsWith('/preview/anatomy');
}

export function courseForPath(pathname: string): string {
  if (isLabPath(pathname)) return LAB_COURSE_ID;
  if (/^\/learn\/medsurg(?:\/|$)/.test(pathname)) return 'med-surg-1';
  return courses[0]!.id;
}

/** The notebook and page a clip lands in by default: the latest page of that notebook, or a new page when it has none. */
export function defaultDestination(pathname: string, pages: readonly NotebookPage[], currentPageId: string | null = null): Destination {
  const courseId = courseForPath(pathname);
  const here = pages.find((page) => page.id === currentPageId && !page.trashed && page.courseId === courseId);
  if (here) return { courseId, pageId: here.id };
  const tops = topPagesOf(pages, courseId);
  const last = tops[tops.length - 1];
  return { courseId, pageId: last ? last.id : 'new' };
}
