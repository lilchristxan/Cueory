/**
 * The text a student types on the board (the Tt tool): a small rich-text document, plain TypeScript with no DOM so Vitest
 * can drive it. A document is paragraphs; a paragraph is runs of text that each carry the same formatting. Every edit that
 * is not plain typing (bold, colour, lists, Enter, paste) is a function here that returns a new document, and the editor
 * (BoardText.tsx) draws the result, so the same text looks the same in every browser.
 *
 * Positions are (paragraph, character offset); a selection is two positions. Formatting keys:
 *   b bold, i italic, u underline, c text colour, h highlight colour, s size, f font, k letter case.
 */
import type { Rect } from './selection';

export type FontKey = 'tnr' | 'lato' | 'calibri';
export type CaseKey = 'upper' | 'lower';
export interface Attrs {
  b?: true;
  i?: true;
  u?: true;
  /** Text colour, an index into the text colours. */
  c?: number;
  /** Highlight colour, an index into the highlight colours. */
  h?: number;
  /** Size in board pixels. */
  s?: number;
  f?: FontKey;
  k?: CaseKey;
}
export type AttrKey = keyof Attrs;
export interface Run { t: string; a: Attrs }
export type ListKind = 'bullet' | 'number';
export interface Para { runs: Run[]; list?: ListKind; align?: 'center' }
export interface TextDoc { paras: Para[] }
export interface Pos { p: number; o: number }
export interface Sel { a: Pos; f: Pos }

/** One box of text on the board: top left in board pixels, a scale (the Select tool resizes it) and its document. */
export interface TextBox { id: string; x: number; y: number; scale: number; doc: TextDoc }

export const FONTS: readonly FontKey[] = ['tnr', 'lato', 'calibri'];
export const FONT_NAMES: Record<FontKey, string> = { tnr: 'Times New Roman', lato: 'Lato', calibri: 'Calibri' };
export const DEFAULT_FONT: FontKey = 'lato';
export const SIZES: readonly number[] = [14, 16, 18, 20, 24, 28, 32, 40];
export const DEFAULT_SIZE = 18;
export const TEXT_COLOR_NAMES = ['Black', 'Blue', 'Red', 'Green', 'Purple'] as const;
export const HIGHLIGHT_NAMES = ['Yellow', 'Green', 'Pink', 'Blue'] as const;
export const CASES: ReadonlyArray<{ key: CaseKey | undefined; label: string }> = [
  { key: undefined, label: 'As typed' },
  { key: 'upper', label: 'ALL CAPS' },
  { key: 'lower', label: 'lowercase' },
];
/** A box of text keeps this far from the board's right edge (the wrap happens before it). */
export const TEXT_MARGIN = 16;
export const MIN_TEXT_SCALE = 0.4;
export const MAX_TEXT_SCALE = 6;

export const emptyDoc = (): TextDoc => ({ paras: [{ runs: [] }] });

const sameAttrs = (x: Attrs, y: Attrs) => x.b === y.b && x.i === y.i && x.u === y.u && x.c === y.c && x.h === y.h && x.s === y.s && x.f === y.f && x.k === y.k;

/** A copy of the attributes with one key set (value) or taken away (undefined). */
export function withAttr(a: Attrs, key: AttrKey, value: unknown): Attrs {
  const n: Record<string, unknown> = { ...a };
  if (value === undefined || value === false) delete n[key];
  else n[key] = value;
  return n as Attrs;
}

export const paraText = (p: Para) => p.runs.map((r) => r.t).join('');
export const paraLen = (p: Para) => p.runs.reduce((n, r) => n + r.t.length, 0);
export const docText = (d: TextDoc) => d.paras.map(paraText).join('\n');
export const isEmptyDoc = (d: TextDoc) => d.paras.every((p) => paraLen(p) === 0);

/** Merges neighbouring runs that look the same, drops empty runs, and always keeps one paragraph. */
export function normalizeDoc(d: TextDoc): TextDoc {
  const paras = d.paras.map((p) => {
    const runs: Run[] = [];
    for (const r of p.runs) {
      if (!r.t) continue;
      const last = runs[runs.length - 1];
      if (last && sameAttrs(last.a, r.a)) runs[runs.length - 1] = { t: last.t + r.t, a: last.a };
      else runs.push({ t: r.t, a: { ...r.a } });
    }
    const n: Para = { runs };
    if (p.list) n.list = p.list;
    if (p.align) n.align = p.align;
    return n;
  });
  return { paras: paras.length ? paras : [{ runs: [] }] };
}

export const sameDoc = (x: TextDoc, y: TextDoc) => JSON.stringify(normalizeDoc(x)) === JSON.stringify(normalizeDoc(y));

/** A document from plain text: a paragraph for each line. */
export function docFromPlain(text: string, a: Attrs = {}): TextDoc {
  return normalizeDoc({ paras: text.split(/\r\n|\r|\n/).map((line) => ({ runs: [{ t: line, a }] })) });
}

export const clampPos = (d: TextDoc, p: Pos): Pos => {
  const pi = Math.min(Math.max(0, p.p), d.paras.length - 1);
  return { p: pi, o: Math.min(Math.max(0, p.o), paraLen(d.paras[pi]!)) };
};
/** After undo or redo gave the text back: a caret where the selection ended, held inside the restored text. */
export function caretAfter(d: TextDoc, s: Sel): Sel {
  const at = clampPos(d, s.f);
  return { a: at, f: at };
}
/**
 * Where the caret goes after undo or redo changed the text from `prev` to `next`: the end of what changed, as a word
 * processor does. When only the look changed (the text is the same), the old caret stays where it was.
 */
export function caretAfterChange(prev: TextDoc, next: TextDoc, old: Sel): Sel {
  const a = docText(prev);
  const b = docText(next);
  if (a === b) return caretAfter(next, old);
  let pre = 0;
  while (pre < a.length && pre < b.length && a[pre] === b[pre]) pre += 1;
  let suf = 0;
  while (suf < a.length - pre && suf < b.length - pre && a[a.length - 1 - suf] === b[b.length - 1 - suf]) suf += 1;
  let idx = b.length - suf;
  let p = 0;
  for (; p < next.paras.length; p += 1) {
    const n = paraLen(next.paras[p]!);
    if (idx <= n) break;
    idx -= n + 1;
  }
  const at = clampPos(next, { p: Math.min(p, next.paras.length - 1), o: Math.max(0, idx) });
  return { a: at, f: at };
}
const cmp = (x: Pos, y: Pos) => (x.p - y.p) || (x.o - y.o);
/** The selection's two ends in document order. */
export function ordered(d: TextDoc, s: Sel): [Pos, Pos] {
  const a = clampPos(d, s.a);
  const f = clampPos(d, s.f);
  return cmp(a, f) <= 0 ? [a, f] : [f, a];
}
export const isCollapsed = (s: Sel) => s.a.p === s.f.p && s.a.o === s.f.o;

/** Runs of a paragraph cut to the characters from..to, each with its attributes. */
function cut(runs: Run[], from: number, to: number): Run[] {
  const out: Run[] = [];
  let at = 0;
  for (const r of runs) {
    const s = Math.max(from, at);
    const e = Math.min(to, at + r.t.length);
    if (e > s) out.push({ t: r.t.slice(s - at, e - at), a: r.a });
    at += r.t.length;
  }
  return out;
}

/** Applies fn to the attributes of every character between two positions. */
function mapRange(d: TextDoc, s: Sel, fn: (a: Attrs) => Attrs): TextDoc {
  const [from, to] = ordered(d, s);
  const paras = d.paras.map((p, i) => {
    if (i < from.p || i > to.p) return p;
    const lo = i === from.p ? from.o : 0;
    const hi = i === to.p ? to.o : paraLen(p);
    if (hi <= lo) return p;
    const runs = [...cut(p.runs, 0, lo), ...cut(p.runs, lo, hi).map((r) => ({ t: r.t, a: fn(r.a) })), ...cut(p.runs, hi, paraLen(p))];
    return { ...p, runs };
  });
  return normalizeDoc({ paras });
}

/** The formatting every character of the selection shares (a key is there only when they all agree). */
export function attrsOf(d: TextDoc, s: Sel): Attrs {
  const [from, to] = ordered(d, s);
  if (isCollapsed(s)) return attrsAt(d, from);
  let common: Attrs | null = null;
  d.paras.forEach((p, i) => {
    if (i < from.p || i > to.p) return;
    const lo = i === from.p ? from.o : 0;
    const hi = i === to.p ? to.o : paraLen(p);
    for (const r of cut(p.runs, lo, hi)) {
      if (!common) { common = { ...r.a }; continue; }
      const c = common as Record<string, unknown>;
      for (const k of Object.keys(c)) if (c[k] !== (r.a as Record<string, unknown>)[k]) delete c[k];
    }
  });
  return common ?? {};
}

/** What a character typed at this position would look like: the one before it, or the first of the paragraph. */
export function attrsAt(d: TextDoc, p: Pos): Attrs {
  const q = clampPos(d, p);
  const para = d.paras[q.p]!;
  const at = q.o > 0 ? q.o - 1 : 0;
  return cut(para.runs, at, at + 1)[0]?.a ?? {};
}

/** Sets a formatting key on the selection (a value), or takes it off (undefined). */
export function setAttr(d: TextDoc, s: Sel, key: AttrKey, value: unknown): TextDoc {
  return mapRange(d, s, (a) => withAttr(a, key, value));
}

/** Where a line's text grew: the characters added between `before` and `after` (null when nothing was added). */
export function insertedRange(before: string, after: string): { from: number; to: number } | null {
  if (after.length <= before.length && after === before) return null;
  let pre = 0;
  while (pre < before.length && pre < after.length && before[pre] === after[pre]) pre++;
  let suf = 0;
  while (suf < before.length - pre && suf < after.length - pre && before[before.length - 1 - suf] === after[after.length - 1 - suf]) suf++;
  const to = after.length - suf;
  return to > pre ? { from: pre, to } : null;
}

/** Gives the selection exactly this look, as typing with a pending format would (keyboards that compose words). */
export function setLook(d: TextDoc, s: Sel, a: Attrs): TextDoc {
  return mapRange(d, s, () => ({ ...a }));
}

/** On the selection: off when all of it has the key, otherwise on. */
export function toggleAttr(d: TextDoc, s: Sel, key: 'b' | 'i' | 'u'): TextDoc {
  const on = attrsOf(d, s)[key] === true;
  return setAttr(d, s, key, on ? undefined : true);
}

/** Every paragraph the selection touches. */
const touched = (d: TextDoc, s: Sel): [number, number] => { const [f, t] = ordered(d, s); return [f.p, t.p]; };

/** Bullets or numbers on the paragraphs of the selection; the same kind again takes it off. */
export function setList(d: TextDoc, s: Sel, kind: ListKind): TextDoc {
  const [lo, hi] = touched(d, s);
  const all = d.paras.slice(lo, hi + 1).every((p) => p.list === kind);
  return { paras: d.paras.map((p, i) => {
    if (i < lo || i > hi) return p;
    const { list: _drop, ...rest } = p;
    return all ? rest : { ...rest, list: kind };
  }) };
}
export function setAlign(d: TextDoc, s: Sel, align: 'left' | 'center'): TextDoc {
  const [lo, hi] = touched(d, s);
  return { paras: d.paras.map((p, i) => {
    if (i < lo || i > hi) return p;
    const { align: _drop, ...rest } = p;
    return align === 'center' ? { ...rest, align: 'center' as const } : rest;
  }) };
}
export const listOf = (d: TextDoc, s: Sel): ListKind | undefined => { const [lo, hi] = touched(d, s); const k = d.paras[lo]?.list; return d.paras.slice(lo, hi + 1).every((p) => p.list === k) ? k : undefined; };
export const alignOf = (d: TextDoc, s: Sel): 'left' | 'center' => { const [lo, hi] = touched(d, s); return d.paras.slice(lo, hi + 1).every((p) => p.align === 'center') ? 'center' : 'left'; };

/** Takes out the selected text. Returns the document and where the caret goes. */
export function deleteRange(d: TextDoc, s: Sel): { doc: TextDoc; at: Pos } {
  const [from, to] = ordered(d, s);
  if (isCollapsed(s)) return { doc: d, at: from };
  const first = d.paras[from.p]!;
  const last = d.paras[to.p]!;
  const merged: Para = { ...first, runs: [...cut(first.runs, 0, from.o), ...cut(last.runs, to.o, paraLen(last))] };
  return { doc: normalizeDoc({ paras: [...d.paras.slice(0, from.p), merged, ...d.paras.slice(to.p + 1)] }), at: from };
}

/** Types text (it may hold line breaks) over the selection, in the given formatting (or that of the text before the caret). */
export function insertText(d: TextDoc, s: Sel, text: string, a?: Attrs): { doc: TextDoc; at: Pos } {
  const del = deleteRange(d, s);
  const at = del.at;
  const attrs = a ?? attrsAt(del.doc, at);
  const lines = text.split(/\r\n|\r|\n/);
  const para = del.doc.paras[at.p]!;
  const before = cut(para.runs, 0, at.o);
  const after = cut(para.runs, at.o, paraLen(para));
  const mid: Para[] = lines.map((line, i) => ({ ...(i === 0 ? para : { ...(para.list ? { list: para.list } : {}), ...(para.align ? { align: para.align } : {}) }), runs: [{ t: line, a: attrs }] }));
  mid[0] = { ...mid[0]!, runs: [...before, ...mid[0]!.runs] };
  const lastI = mid.length - 1;
  mid[lastI] = { ...mid[lastI]!, runs: [...mid[lastI]!.runs, ...after] };
  const doc = normalizeDoc({ paras: [...del.doc.paras.slice(0, at.p), ...mid, ...del.doc.paras.slice(at.p + 1)] });
  return { doc, at: { p: at.p + lastI, o: (lastI === 0 ? at.o : 0) + lines[lastI]!.length } };
}

/**
 * Enter. An empty bullet or numbered line ends the list; otherwise the paragraph splits at the caret and the new one keeps
 * the list kind and alignment.
 */
export function splitPara(d: TextDoc, s: Sel): { doc: TextDoc; at: Pos } {
  const del = deleteRange(d, s);
  const at = del.at;
  const para = del.doc.paras[at.p]!;
  if (para.list && paraLen(para) === 0) {
    const { list: _drop, ...rest } = para;
    return { doc: { paras: del.doc.paras.map((p, i) => (i === at.p ? rest : p)) }, at };
  }
  const head: Para = { ...para, runs: cut(para.runs, 0, at.o) };
  const tail: Para = { ...para, runs: cut(para.runs, at.o, paraLen(para)) };
  return { doc: normalizeDoc({ paras: [...del.doc.paras.slice(0, at.p), head, tail, ...del.doc.paras.slice(at.p + 1)] }), at: { p: at.p + 1, o: 0 } };
}

/**
 * Enter, the way a word processor does it: the new line starts with the look of the text before the caret (font, size,
 * colour, bold...), so typing carries on the same. `pending` (a look chosen with no selection) wins. When the new line already
 * has text after the caret, its own look is kept and nothing is carried.
 */
export function splitKeepingLook(d: TextDoc, s: Sel, pending: Attrs | null): { doc: TextDoc; at: Pos; pending: Attrs | null } {
  const [from] = ordered(d, s);
  const look = pending ?? attrsAt(deleteRange(d, s).doc, from);
  const r = splitPara(d, s);
  const created = r.doc.paras.length > normalizeDoc(d).paras.length || r.at.p > from.p;
  const emptyNew = created && paraLen(r.doc.paras[r.at.p]!) === 0 && r.doc.paras[r.at.p]!.list === d.paras[from.p]?.list;
  return { ...r, pending: emptyNew && Object.keys(look).length ? look : null };
}

/** Backspace at the very start of a bullet or numbered line takes the bullet off first. */
export function backspaceAtStart(d: TextDoc, p: Pos): TextDoc | null {
  const para = d.paras[p.p];
  if (!para || p.o !== 0 || !para.list) return null;
  const { list: _drop, ...rest } = para;
  return { paras: d.paras.map((q, i) => (i === p.p ? rest : q)) };
}

// ---------- geometry of a box of text on the board ----------

export const clampScale = (n: number) => Math.min(MAX_TEXT_SCALE, Math.max(MIN_TEXT_SCALE, n));
/** The box's rectangle in board pixels, from its measured unscaled size. */
export function textBounds(t: TextBox, size: { w: number; h: number } | undefined): Rect {
  const w = (size?.w ?? 0) * t.scale;
  const h = (size?.h ?? 0) * t.scale;
  return { x: t.x, y: t.y, w: Math.max(w, 24), h: Math.max(h, 24) };
}
export function translateText(t: TextBox, dx: number, dy: number): TextBox {
  return { ...t, x: Math.round((t.x + dx) * 10) / 10, y: Math.round((t.y + dy) * 10) / 10 };
}
/** Scaled about an anchor: the corner moves like a point, and the text grows by the geometric mean of the two stretches. */
export function scaleText(t: TextBox, anchor: [number, number], sx: number, sy: number): TextBox {
  const r1 = (n: number) => Math.round(n * 10) / 10;
  return { ...t, x: r1(anchor[0] + (t.x - anchor[0]) * sx), y: r1(anchor[1] + (t.y - anchor[1]) * sy), scale: clampScale(Math.round(t.scale * Math.sqrt(sx * sy) * 1000) / 1000) };
}
