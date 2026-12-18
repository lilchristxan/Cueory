import { describe, expect, it } from 'vitest';
import {
  attrsOf, backspaceAtStart, caretAfter, deleteRange, docFromPlain, docText, emptyDoc, insertText, isEmptyDoc, listOf, normalizeDoc, scaleText, setAlign, setAttr, setList,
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
