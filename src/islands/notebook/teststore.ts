import type { AutosaveStore } from './autosave';
import type { NotebookPage } from './pages';

/**
 * Test builds only. A Playwright test puts a store on `window.__cueoryNotebookStore` before the page loads, and the
 * editor uses it in place of the real one. It is read only when the build allows previews (the same switch as the
 * editor's no-account mode: staging, previews and local builds, never the live site) and the address says ?preview=1.
 */
export function injectedStore(previewAllowed: boolean): AutosaveStore | null {
  if (!previewAllowed || typeof window === 'undefined') return null;
  if (new URLSearchParams(window.location.search).get('preview') !== '1') return null;
  const candidate = (window as unknown as { __cueoryNotebookStore?: { savePage?: unknown } }).__cueoryNotebookStore;
  if (!candidate || typeof candidate.savePage !== 'function') return null;
  const save = candidate.savePage as (page: NotebookPage) => Promise<void>;
  return { persists: true, savePage: (page) => save.call(candidate, page) };
}
