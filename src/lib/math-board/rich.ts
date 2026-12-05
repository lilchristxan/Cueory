/** Splits sample text with <strong>...</strong> into plain pieces, so a page renders it as elements and never as HTML. */
export interface RichPiece { text: string; strong: boolean }

export function richParts(input: string): RichPiece[] {
  const out: RichPiece[] = [];
  const re = /<strong>([\s\S]*?)<\/strong>/g;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(input))) {
    if (m.index > last) out.push({ text: input.slice(last, m.index), strong: false });
    out.push({ text: m[1]!, strong: true });
    last = m.index + m[0].length;
  }
  if (last < input.length) out.push({ text: input.slice(last), strong: false });
  // Pieces render as React text nodes (escaped). Tags are stripped until none remain, then any stray angle bracket is dropped.
  return out.map((p) => ({ ...p, text: stripTags(p.text) }));
}

function stripTags(s: string): string {
  let prev: string;
  do {
    prev = s;
    s = s.replace(/<[^<>]*>/g, '');
  } while (s !== prev);
  return s.replace(/[<>]/g, '');
}

/** The same text with the markers removed, for reading aloud. */
export function plainText(input: string): string {
  return richParts(input).map((p) => p.text).join('');
}
