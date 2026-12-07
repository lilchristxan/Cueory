import type { JSONContent } from '@tiptap/core';
import type { Destination } from './clipdestination';
import { addPage, findPage, setDoc, untitled, type NotebookPage } from './pages';

/** Something a student saves from a study page: a piece of text, or a picture, with the page it came from. */
export type Clip =
  | { kind: 'text'; text: string; sourceTitle: string; sourcePath: string }
  | { kind: 'image'; src: string; alt: string; sourceTitle: string; sourcePath: string };

export const MAX_CLIP_TEXT = 5000;

export function cleanText(text: string): string {
  return text.replace(/\r\n?/g, '\n').replace(/[ \t]+/g, ' ').replace(/ ?\n ?/g, '\n').replace(/\n{3,}/g, '\n\n').trim().slice(0, MAX_CLIP_TEXT);
}

/** Only pictures from this site (relative or same-origin) are clipped: the page's content policy allows no others. */
export function isClippableImage(src: string, origin: string): boolean {
  if (!src) return false;
  try {
    const url = new URL(src, origin);
    return url.origin === origin && (url.protocol === 'http:' || url.protocol === 'https:');
  } catch {
    return false;
  }
}

/** Only a path on this site is kept as the source link. */
function sourceHref(path: string): string {
  return path.startsWith('/') && !path.startsWith('//') ? path : '/';
}

function sourceLine(clip: Clip): JSONContent {
  return {
    type: 'paragraph',
    content: [
      { type: 'text', text: 'From ' },
      { type: 'text', text: clip.sourceTitle || clip.sourcePath, marks: [{ type: 'link', attrs: { href: sourceHref(clip.sourcePath) } }] },
    ],
  };
}

/** The blocks a clip adds to a page. */
export function clipBlocks(clip: Clip): JSONContent[] {
  if (clip.kind === 'image') {
    return [{ type: 'image', attrs: { src: clip.src, alt: clip.alt } }, sourceLine(clip)];
  }
  const paragraphs = cleanText(clip.text).split(/\n{2,}/).filter(Boolean).map((part): JSONContent => ({ type: 'paragraph', content: [{ type: 'text', text: part.replace(/\n/g, ' ') }] }));
  return [{ type: 'blockquote', content: paragraphs.length ? paragraphs : [{ type: 'paragraph' }] }, sourceLine(clip)];
}

function isBlankDoc(doc: JSONContent | null): boolean {
  const blocks = doc?.content ?? [];
  return blocks.length === 0 || (blocks.length === 1 && blocks[0]!.type === 'paragraph' && !blocks[0]!.content?.length);
}

/** The page's document with the clip added at the end (a page that is still empty is replaced, not padded). */
export function appendClip(doc: JSONContent | null, clip: Clip): JSONContent {
  const blocks = clipBlocks(clip);
  const existing = isBlankDoc(doc) ? [] : doc!.content ?? [];
  return { type: 'doc', content: [...existing, ...blocks, { type: 'paragraph' }] };
}

export function clipTitle(clip: Clip): string {
  if (clip.kind === 'image') return clip.alt.trim().slice(0, 60) || 'Saved picture';
  const first = cleanText(clip.text).split('\n')[0] ?? '';
  return first.length > 48 ? `${first.slice(0, 47).trimEnd()}…` : first || untitled;
}

/** Put a clip on the chosen page, or on a new page in the chosen notebook. Returns the new list and the page it landed on. */
export function insertClip(pages: readonly NotebookPage[], destination: Destination, clip: Clip): { pages: NotebookPage[]; page: NotebookPage } {
  const target = destination.pageId === 'new' ? undefined : findPage(pages, destination.pageId);
  if (target && !target.trashed) {
    const updated = setDoc(pages, target.id, appendClip(target.doc, clip));
    return { pages: updated, page: findPage(updated, target.id)! };
  }
  const made = addPage(pages, { courseId: destination.courseId, title: clipTitle(clip), doc: appendClip(null, clip) });
  return { pages: made.pages, page: made.page };
}
