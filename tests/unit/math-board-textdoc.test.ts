import { describe, expect, it } from 'vitest';
import {
  attrsOf, backspaceAtStart, caretAfter, caretAfterChange, splitKeepingLook, deleteRange, docFromPlain, docText, emptyDoc, insertText, isEmptyDoc, listOf, normalizeDoc, scaleText, setAlign, setAttr, setList, setLook, insertedRange,
  splitPara, textBounds, toggleAttr, translateText, alignOf, type Sel, type TextBox,
} from '../../src/lib/math-board/textdoc';

const sel = (p1: number, o1: number, p2 = p1, o2 = o1): Sel => ({ a: { p: p1, o: o1 }, f: { p: p2, o: o2 } });

describe('text document', () => {
  it('starts empty and reads back plain text', () => {
    expect(isEmptyDoc(emptyDoc())).toBe(true);
    const d = docFromPlain('one\ntwo');
    expect(d.paras).toHaveLength(2);
    expect(docText(d)).toBe('one\ntwo');
  });

  it('bold on a selection splits the runs, and toggling again takes it off', () => {
    const d = docFromPlain('hello world');
    const b = toggleAttr(d, sel(0, 0, 0, 5), 'b');
    expect(b.paras[0]!.runs.map((r) => [r.t, r.a.b])).toEqual([['hello', true], [' world', undefined]]);
    expect(attrsOf(b, sel(0, 0, 0, 5)).b).toBe(true);
    expect(attrsOf(b, sel(0, 0, 0, 11)).b).toBeUndefined();
    expect(normalizeDoc(toggleAttr(b, sel(0, 0, 0, 5), 'b'))).toEqual(normalizeDoc(d));
    // Mixed selection: toggling turns it all on.
    expect(attrsOf(toggleAttr(b, sel(0, 0, 0, 11), 'b'), sel(0, 0, 0, 11)).b).toBe(true);
  });

  it('colour, highlight, size, font and case are set and removed per character', () => {
    let d = docFromPlain('abcdef');
    d = setAttr(d, sel(0, 1, 0, 3), 'c', 2);
    d = setAttr(d, sel(0, 1, 0, 3), 'h', 0);
    d = setAttr(d, sel(0, 0, 0, 6), 's', 24);
    d = setAttr(d, sel(0, 0, 0, 6), 'f', 'tnr');
    d = setAttr(d, sel(0, 3, 0, 6), 'k', 'upper');
    expect(attrsOf(d, sel(0, 1, 0, 3))).toMatchObject({ c: 2, h: 0, s: 24, f: 'tnr' });
    expect(attrsOf(d, sel(0, 3, 0, 6)).k).toBe('upper');
    d = setAttr(d, sel(0, 1, 0, 3), 'c', undefined);
    expect(attrsOf(d, sel(0, 1, 0, 3)).c).toBeUndefined();
  });

  it('works across paragraphs and ignores a collapsed range for formatting', () => {
    const d = docFromPlain('one\ntwo\nthree');
    const u = setAttr(d, sel(0, 1, 2, 2), 'u', true);
    expect(attrsOf(u, sel(1, 0, 1, 3)).u).toBe(true);
    expect(attrsOf(u, sel(0, 0, 0, 3)).u).toBeUndefined();
    expect(docText(setAttr(d, sel(1, 1), 'b', true))).toBe('one\ntwo\nthree');
  });

  it('lists and alignment apply to every touched paragraph; the same list again removes it', () => {
    let d = docFromPlain('a\nb\nc');
    d = setList(d, sel(0, 0, 1, 1), 'bullet');
    expect(d.paras.map((p) => p.list)).toEqual(['bullet', 'bullet', undefined]);
    expect(listOf(d, sel(0, 0, 1, 0))).toBe('bullet');
    d = setList(d, sel(1, 0, 2, 0), 'number');
    expect(d.paras.map((p) => p.list)).toEqual(['bullet', 'number', 'number']);
    d = setList(d, sel(1, 0, 2, 0), 'number');
    expect(d.paras.map((p) => p.list)).toEqual(['bullet', undefined, undefined]);
    d = setAlign(d, sel(2, 0), 'center');
    expect(alignOf(d, sel(2, 0))).toBe('center');
    expect(alignOf(setAlign(d, sel(2, 0), 'left'), sel(2, 0))).toBe('left');
  });

  it('typing, deleting and Enter', () => {
    let d = docFromPlain('hello world');
    const bold = toggleAttr(d, sel(0, 0, 0, 5), 'b');
    // Typed text takes the look of the text before the caret.
    const t = insertText(bold, sel(0, 5), '!');
    expect(t.doc.paras[0]!.runs[0]).toEqual({ t: 'hello!', a: { b: true } });
    expect(t.at).toEqual({ p: 0, o: 6 });
    // Explicit formatting wins (a pending format at the caret).
    expect(insertText(d, sel(0, 5), 'X', { i: true }).doc.paras[0]!.runs[1]).toEqual({ t: 'X', a: { i: true } });
    // Paste with line breaks makes paragraphs and puts the caret at the end.
    const p = insertText(d, sel(0, 5, 0, 6), 'A\nB\nC');
    expect(docText(p.doc)).toBe('helloA\nB\nCworld');
    expect(p.at).toEqual({ p: 2, o: 1 });
    // Delete across paragraphs joins them.
    const two = docFromPlain('abc\ndef');
    expect(docText(deleteRange(two, sel(0, 1, 1, 2)).doc)).toBe('af');
    // Enter splits at the caret.
    const s = splitPara(docFromPlain('abcd'), sel(0, 2));
    expect(docText(s.doc)).toBe('ab\ncd');
    expect(s.at).toEqual({ p: 1, o: 0 });
  });

  it('Enter keeps a list going, and on an empty item ends it; Backspace at the start takes the bullet off first', () => {
    let d = setList(docFromPlain('item'), sel(0, 0), 'bullet');
    const s = splitPara(d, sel(0, 4));
    expect(s.doc.paras.map((p) => p.list)).toEqual(['bullet', 'bullet']);
    const end = splitPara(s.doc, sel(1, 0));
    expect(end.doc.paras.map((p) => p.list)).toEqual(['bullet', undefined]);
    expect(backspaceAtStart(d, { p: 0, o: 0 })!.paras[0]!.list).toBeUndefined();
    expect(backspaceAtStart(d, { p: 0, o: 2 })).toBeNull();
    expect(backspaceAtStart(docFromPlain('x'), { p: 0, o: 0 })).toBeNull();
  });

  it('merges neighbouring runs that look the same', () => {
    const d = normalizeDoc({ paras: [{ runs: [{ t: 'a', a: { b: true } }, { t: '', a: {} }, { t: 'b', a: { b: true } }] }] });
    expect(d.paras[0]!.runs).toEqual([{ t: 'ab', a: { b: true } }]);
  });
});

describe('text box geometry', () => {
  const box: TextBox = { id: 't1', x: 100, y: 50, scale: 1, doc: emptyDoc() };
  it('bounds follow the measured size and the scale', () => {
    expect(textBounds({ ...box, scale: 2 }, { w: 100, h: 40 })).toEqual({ x: 100, y: 50, w: 200, h: 80 });
    expect(textBounds(box, undefined).w).toBeGreaterThan(0);
  });
  it('moves and scales about an anchor, within limits', () => {
    expect(translateText(box, 8, -4)).toMatchObject({ x: 108, y: 46 });
    const s = scaleText(box, [0, 0], 2, 2);
    expect(s).toMatchObject({ x: 200, y: 100, scale: 2 });
    expect(scaleText(box, [0, 0], 100, 100).scale).toBe(6);
    expect(scaleText(box, [0, 0], 0.01, 0.01).scale).toBe(0.4);
  });
});

describe('caret after undo', () => {
  it('is collapsed at the end of the old selection, held inside the restored text', () => {
    const d = docFromPlain('abc');
    expect(caretAfter(d, sel(0, 0, 0, 3))).toEqual({ a: { p: 0, o: 3 }, f: { p: 0, o: 3 } });
    expect(caretAfter(d, sel(0, 3, 0, 1))).toEqual({ a: { p: 0, o: 1 }, f: { p: 0, o: 1 } });
    // The restored text is shorter or has fewer paragraphs: clamp.
    expect(caretAfter(d, sel(0, 0, 0, 9)).f).toEqual({ p: 0, o: 3 });
    expect(caretAfter(d, sel(4, 7)).f).toEqual({ p: 0, o: 3 });
    expect(caretAfter(emptyDoc(), sel(2, 5)).f).toEqual({ p: 0, o: 0 });
  });
});

describe('editing like a word processor', () => {
  const look = { f: 'calibri' as const, s: 20, b: true as const, c: 2 };
  const styled = () => normalizeDoc({ paras: [{ runs: [{ t: 'ab', a: look }] }] });

  it('Enter at the end of a formatted line carries the look to the next line', () => {
    const r = splitKeepingLook(styled(), sel(0, 2), null);
    expect(docText(r.doc)).toBe('ab\n');
    expect(r.pending).toEqual(look);
    expect(r.at).toEqual({ p: 1, o: 0 });
    // Typing there uses it.
    expect(insertText(r.doc, { a: r.at, f: r.at }, 'c', r.pending ?? undefined).doc.paras[1]!.runs).toEqual([{ t: 'c', a: look }]);
  });
  it('a look chosen with no selection wins over the old one', () => {
    expect(splitKeepingLook(styled(), sel(0, 2), { i: true }).pending).toEqual({ i: true });
  });
  it('in a list the next item keeps both the list and the look; an empty item leaves the list and carries nothing', () => {
    const list = setList(styled(), sel(0, 0), 'bullet');
    const r = splitKeepingLook(list, sel(0, 2), null);
    expect(r.doc.paras.map((p) => p.list)).toEqual(['bullet', 'bullet']);
    expect(r.pending).toEqual(look);
    const end = splitKeepingLook(r.doc, { a: r.at, f: r.at }, r.pending);
    expect(end.doc.paras.map((p) => p.list)).toEqual(['bullet', undefined]);
    expect(end.pending).toBeNull();
  });
  it('Enter in the middle of a run keeps the look on both halves and carries nothing (the text after the caret has its own)', () => {
    const r = splitKeepingLook(styled(), sel(0, 1), null);
    expect(r.doc.paras.map((p) => p.runs.map((q) => [q.t, q.a.b]))).toEqual([[['a', true]], [['b', true]]]);
    expect(r.pending).toBeNull();
  });
  it('Enter over a selection replaces it; Enter at the start of a line leaves an empty line above', () => {
    expect(docText(splitKeepingLook(docFromPlain('abcd'), sel(0, 1, 0, 3), null).doc)).toBe('a\nd');
    expect(docText(splitKeepingLook(docFromPlain('ab'), sel(0, 0), null).doc)).toBe('\nab');
  });
  it('typing at the start, middle and end of a run takes the look of the text before the caret (the first character at the start)', () => {
    const d = styled();
    expect(insertText(d, sel(0, 0), 'X').doc.paras[0]!.runs).toEqual([{ t: 'Xab', a: look }]);
    expect(insertText(d, sel(0, 1), 'X').doc.paras[0]!.runs).toEqual([{ t: 'aXb', a: look }]);
    expect(insertText(d, sel(0, 2), 'X').doc.paras[0]!.runs).toEqual([{ t: 'abX', a: look }]);
  });
  it('select all then type replaces everything with one plain-looking run; paste of several lines makes lines', () => {
    const d = docFromPlain('one\ntwo');
    const r = insertText(d, sel(0, 0, 1, 3), 'z');
    expect(docText(r.doc)).toBe('z');
    expect(docText(insertText(docFromPlain('ab'), sel(0, 1), 'x\ny\nz').doc)).toBe('ax\ny\nzb');
  });
  it('Backspace and Delete across run and paragraph boundaries', () => {
    const mixed = normalizeDoc({ paras: [{ runs: [{ t: 'ab', a: { b: true } }, { t: 'cd', a: {} }] }, { runs: [{ t: 'ef', a: { i: true } }] }] });
    // Backspace after b: the bold run shortens; Delete before c joins runs of the same look only.
    expect(deleteRange(mixed, sel(0, 1, 0, 2)).doc.paras[0]!.runs.map((r) => r.t)).toEqual(['a', 'cd']);
    // Backspace at the start of line two (the range from the end of line one to its start) joins the lines, each keeping its look.
    const joined = deleteRange(mixed, sel(0, 4, 1, 0)).doc;
    expect(joined.paras).toHaveLength(1);
    expect(joined.paras[0]!.runs.map((r) => [r.t, r.a.b, r.a.i])).toEqual([['ab', true, undefined], ['cd', undefined, undefined], ['ef', undefined, true]]);
    // Delete of the line break at the end of line one gives the same result.
    expect(docText(deleteRange(mixed, sel(0, 4, 1, 0)).doc)).toBe('abcdef');
    // A selection across lines in the middle.
    expect(docText(deleteRange(mixed, sel(0, 3, 1, 1)).doc)).toBe('abcf');
  });
});

describe('composed words (phone keyboards)', () => {
  it('gives the composed range exactly the pending look and leaves the rest as it was', () => {
    const d = docFromPlain('ab', { c: 1 });
    const typed = insertText(d, sel(0, 2), 'cd').doc;
    const out = setLook(typed, sel(0, 2, 0, 4), { b: true, s: 20 });
    const runs = normalizeDoc(out).paras[0]!.runs;
    expect(runs).toEqual([{ t: 'ab', a: { c: 1 } }, { t: 'cd', a: { b: true, s: 20 } }]);
  });
});

describe('letters a keyboard added', () => {
  it('finds only the added letters, wherever they went', () => {
    expect(insertedRange('plain ', 'plain word')).toEqual({ from: 6, to: 10 });
    expect(insertedRange('one two', 'oneX two')).toEqual({ from: 3, to: 4 });
    expect(insertedRange('wor next', 'word next')).toEqual({ from: 3, to: 4 });
    expect(insertedRange('same', 'same')).toBeNull();
    expect(insertedRange('abc', 'ab')).toBeNull();
  });
});

describe('caret after undo and redo', () => {
  it('goes to the end of what changed, not the old position clamped', () => {
    expect(caretAfterChange(docFromPlain('abc'), docFromPlain('abcd'), sel(0, 3)).f).toEqual({ p: 0, o: 4 });
    expect(caretAfterChange(docFromPlain('abcd'), docFromPlain('abc'), sel(0, 4)).f).toEqual({ p: 0, o: 3 });
    expect(caretAfterChange(docFromPlain('abcd'), docFromPlain('ab\ncd'), sel(0, 2)).f).toEqual({ p: 1, o: 0 });
    expect(caretAfterChange(docFromPlain('ab\ncd'), docFromPlain('abcd'), sel(1, 0)).f).toEqual({ p: 0, o: 2 });
    expect(caretAfterChange(docFromPlain('Xabcd'), docFromPlain('abcd'), sel(0, 1)).f).toEqual({ p: 0, o: 0 });
  });
  it('keeps the old caret when only the look changed', () => {
    expect(caretAfterChange(docFromPlain('abc'), docFromPlain('abc'), sel(0, 3)).f).toEqual({ p: 0, o: 3 });
  });
});
