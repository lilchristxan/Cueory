import type { BlockKind } from './blocks';

/**
 * The silent markdown shortcuts: typing the marker and a space at the start of an empty line turns it into a block,
 * and the marker disappears. Pure string logic; the editor plugin (extensions.ts) applies the result.
 */
export function matchShortcut(textBeforeSpace: string): BlockKind | null {
  switch (textBeforeSpace) {
    case '#':
      return 'h1';
    case '##':
      return 'h2';
    case '###':
      return 'h3';
    case '-':
    case '*':
      return 'bullet';
    case '[]':
    case '[ ]':
      return 'todo';
    case '>':
      return 'quote';
    default:
      return /^\d{1,3}\.$/.test(textBeforeSpace) ? 'number' : null;
  }
}

export interface SlashContext {
  /** What was typed after the slash. */
  query: string;
  /** How many characters, slash included, to remove when a block is chosen. */
  length: number;
}

/** A "/" at the start of a line or after a space opens the block menu; the text after it filters the menu. */
export function slashContext(textBeforeCursor: string): SlashContext | null {
  const found = /(?:^|\s)\/([A-Za-z0-9-]*(?: [A-Za-z0-9-]*)?)$/.exec(textBeforeCursor);
  if (!found) return null;
  return { query: found[1]!, length: found[1]!.length + 1 };
}

const schemes = /^[a-z][a-z0-9+.-]*:/i;
const allowedSchemes = new Set(['http:', 'https:', 'mailto:']);

/** A link address the editor accepts: web or email addresses only. A bare address gets https://. Null when it is not usable. */
export function normalizeHref(input: string): string | null {
  const text = input.trim();
  if (!text || /\s/.test(text)) return null;
  const withScheme = schemes.test(text) ? text : /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(text) ? `mailto:${text}` : `https://${text}`;
  try {
    const url = new URL(withScheme);
    if (!allowedSchemes.has(url.protocol)) return null;
    if (url.protocol !== 'mailto:' && !url.hostname.includes('.')) return null;
    return url.protocol === 'mailto:' ? withScheme : url.href;
  } catch {
    return null;
  }
}
