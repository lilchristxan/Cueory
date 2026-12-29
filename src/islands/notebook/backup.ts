import { exportPagesJson } from './io';
import type { NotebookPage } from './pages';

/**
 * The file "Download a copy" saves (named like Export all's): the pages that are not saved yet, or the whole notebook when
 * none of them can be exported. It is the same JSON backup that Export all writes and Import reads.
 */
export function backupForDownload(pages: readonly NotebookPage[], unsavedIds: readonly string[], now = new Date()): { text: string; filename: string } {
  const unsaved = new Set(unsavedIds);
  const pending = pages.filter((page) => unsaved.has(page.id) && !page.trashed);
  if (pending.length > 0) return { text: exportPagesJson(pending, now), filename: 'cueory-notebook.json' };
  return { text: exportPagesJson(pages, now), filename: 'cueory-notebook.json' };
}
