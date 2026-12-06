import { blanksOf, flatText, type Line } from './model';

/**
 * Reading what a student selected. A line's text sits in "pieces" (text runs and blank chips) that each carry data-start,
 * the position of their first character in the line's flat text (flatText in model.ts). A browser selection is turned into
 * a start and an end in that flat text; nothing here changes the line.
 */

const pieceOf = (node: Node, root: HTMLElement): HTMLElement | null => {
  const element = node instanceof HTMLElement ? node : node.parentElement;
  const piece = element?.closest<HTMLElement>('[data-start]') ?? null;
  return piece && root.contains(piece) ? piece : null;
};

const pieceStart = (piece: HTMLElement): number => Number(piece.dataset.start);
const pieceEnd = (piece: HTMLElement): number => (piece.dataset.end !== undefined ? Number(piece.dataset.end) : pieceStart(piece) + (piece.textContent ?? '').length);

function position(root: HTMLElement, node: Node, offset: number): number | null {
  if (node === root) {
    const pieces = [...root.children].filter((child): child is HTMLElement => child instanceof HTMLElement && child.dataset.start !== undefined);
    if (!pieces.length) return 0;
    const at = [...root.childNodes][offset];
    const next = at instanceof HTMLElement && at.dataset.start !== undefined ? at : null;
    return next ? pieceStart(next) : pieceEnd(pieces[pieces.length - 1]!);
  }
  const piece = pieceOf(node, root);
  if (!piece) return null;
  if (node.nodeType === Node.TEXT_NODE && piece.dataset.end === undefined) return pieceStart(piece) + offset;
  // A boundary inside a chip, or between a text run's children: before the chip or after it.
  const before = node === piece ? offset === 0 : offset === 0 && node.parentElement === piece;
  return before ? pieceStart(piece) : pieceEnd(piece);
}

export interface PointerSelection { lineId: string; start: number; end: number }

/** The current browser selection, if it lies inside one line's text and is not empty. */
export function readNativeSelection(): PointerSelection | null {
  const selection = window.getSelection();
  if (!selection || selection.isCollapsed || selection.rangeCount === 0) return null;
  const range = selection.getRangeAt(0);
  const host = (range.commonAncestorContainer instanceof HTMLElement ? range.commonAncestorContainer : range.commonAncestorContainer.parentElement)?.closest<HTMLElement>('[data-line]');
  if (!host?.dataset.line) return null;
  if ((range.startContainer instanceof HTMLElement ? range.startContainer : range.startContainer.parentElement)?.closest('[role="dialog"]')) return null;
  const start = position(host, range.startContainer, range.startOffset);
  const end = position(host, range.endContainer, range.endOffset);
  if (start === null || end === null || start === end) return null;
  return { lineId: host.dataset.line, start: Math.min(start, end), end: Math.max(start, end) };
}

export interface Word { start: number; end: number }

/** The words that sit in plain text (not in a blank) of a line, with their positions in the flat text, for keyboard selection. */
export function textWords(line: Line): Word[] {
  const words: Word[] = [];
  let at = 0;
  for (const seg of line.segs) {
    if (seg.kind === 'text') {
      for (const match of seg.text.matchAll(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu)) words.push({ start: at + match.index, end: at + match.index + match[0].length });
      at += seg.text.length;
    } else at += seg.word.length;
  }
  return words;
}

export const hasBlanks = (line: Line): boolean => blanksOf(line).length > 0;
export const flatLength = (line: Line): number => flatText(line).length;
