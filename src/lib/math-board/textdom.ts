/**
 * The DOM side of the text tool: draw a document into an editable element, read it back after the browser edited it, and
 * map between DOM selections and (paragraph, offset) positions. Formatting lives in data-* attributes (never style="..."),
 * and tokens.css gives each its look, so the content security policy is never touched.
 */
import { normalizeDoc, paraLen, type Attrs, type Para, type Pos, type Run, type Sel, type TextDoc } from './textdoc';

const NUM_KEYS: Array<['c' | 'h' | 's', string]> = [['c', 'c'], ['h', 'h'], ['s', 's']];

/** Draws the document into `el`: a div for each paragraph, a span for each run with formatting. */
export function renderDoc(el: HTMLElement, doc: TextDoc): void {
  el.textContent = '';
  for (const p of doc.paras) {
    const div = document.createElement('div');
    div.className = 'tx-p';
    if (p.list) div.dataset.list = p.list;
    if (p.align) div.dataset.align = p.align;
    if (paraLen(p) === 0) div.appendChild(document.createElement('br'));
    for (const r of p.runs) {
      const keys = Object.keys(r.a);
      if (!keys.length) { div.appendChild(document.createTextNode(r.t)); continue; }
      const span = document.createElement('span');
      span.className = 'tx-r';
      const a = r.a;
      if (a.b) span.dataset.b = '1';
      if (a.i) span.dataset.i = '1';
      if (a.u) span.dataset.u = '1';
      for (const [k, name] of NUM_KEYS) if (a[k] !== undefined) span.dataset[name] = String(a[k]);
      if (a.f) span.dataset.f = a.f;
      if (a.k) span.dataset.k = a.k;
      span.textContent = r.t;
      div.appendChild(span);
    }
    el.appendChild(div);
  }
}

const BLOCK = new Set(['DIV', 'P', 'LI', 'UL', 'OL']);

function attrsOfNode(n: HTMLElement, base: Attrs): Attrs {
  const a: Attrs = { ...base };
  const d = n.dataset;
  if (d.b) a.b = true;
  if (d.i) a.i = true;
  if (d.u) a.u = true;
  if (d.c !== undefined) a.c = Number(d.c);
  if (d.h !== undefined) a.h = Number(d.h);
  if (d.s !== undefined) a.s = Number(d.s);
  if (d.f === 'tnr' || d.f === 'lato' || d.f === 'calibri') a.f = d.f;
  if (d.k === 'upper' || d.k === 'lower') a.k = d.k;
  // Tags the browser may add by itself.
  if (n.tagName === 'B' || n.tagName === 'STRONG') a.b = true;
  if (n.tagName === 'I' || n.tagName === 'EM') a.i = true;
  if (n.tagName === 'U') a.u = true;
  return a;
}

/** Reads the document back from the editable element, whatever shape the browser left it in. */
export function parseDom(el: HTMLElement): TextDoc {
  const paras: Para[] = [];
  let cur: Para | null = null;
  const start = (src?: HTMLElement) => {
    cur = { runs: [] };
    if (src?.dataset.list === 'bullet' || src?.dataset.list === 'number') cur.list = src.dataset.list;
    if (src?.dataset.align === 'center') cur.align = 'center';
    paras.push(cur);
    return cur;
  };
  const walk = (node: Node, attrs: Attrs, p: Para) => {
    for (const c of Array.from(node.childNodes)) {
      if (c.nodeType === Node.TEXT_NODE) {
        const t = (c.textContent ?? '').replace(/\u200b/g, '');
        if (t) p.runs.push({ t, a: attrs } as Run);
      } else if (c instanceof HTMLElement) {
        if (c.tagName === 'BR') continue;
        if (BLOCK.has(c.tagName)) {
          const q = start(c);
          walk(c, attrsOfNode(c, attrs), q);
        } else walk(c, attrsOfNode(c, attrs), p);
      }
    }
  };
  const first = start();
  walk(el, {}, first);
  // A start paragraph that stayed empty only because the content began with a block is dropped.
  if (paras.length > 1 && first.runs.length === 0 && !first.list) paras.shift();
  return normalizeDoc({ paras });
}

/** True when the element holds exactly what renderDoc makes (so nothing needs redrawing). */
export function isCanonical(el: HTMLElement): boolean {
  if (!el.firstChild) return false;
  for (const c of Array.from(el.childNodes)) {
    if (!(c instanceof HTMLElement) || c.tagName !== 'DIV' || !c.classList.contains('tx-p')) return false;
    for (const k of Array.from(c.querySelectorAll('*'))) if (!(k.tagName === 'SPAN' && k.classList.contains('tx-r')) && k.tagName !== 'BR') return false;
    if (c.querySelector('.tx-r .tx-r')) return false;
  }
  return true;
}

/** A DOM point as (paragraph, offset). */
export function posFromDom(el: HTMLElement, node: Node, offset: number): Pos {
  const paras = Array.from(el.children);
  if (node === el) {
    const i = Math.min(offset, paras.length - 1);
    return { p: Math.max(0, i), o: offset > i ? (paras[i]?.textContent ?? '').replace(/\u200b/g, '').length : 0 };
  }
  let para: Node | null = node;
  while (para && para.parentNode !== el) para = para.parentNode;
  const p = para ? paras.indexOf(para as Element) : 0;
  if (!para) return { p: 0, o: 0 };
  const r = document.createRange();
  r.selectNodeContents(para);
  r.setEnd(node, offset);
  return { p: Math.max(0, p), o: r.toString().replace(/\u200b/g, '').length };
}

/** The selection inside `el`, or null when it is elsewhere. */
export function readSel(el: HTMLElement): Sel | null {
  const s = window.getSelection();
  if (!s || !s.anchorNode || !s.focusNode || !el.contains(s.anchorNode) || !el.contains(s.focusNode)) return null;
  return { a: posFromDom(el, s.anchorNode, s.anchorOffset), f: posFromDom(el, s.focusNode, s.focusOffset) };
}

function domPoint(el: HTMLElement, pos: Pos): [Node, number] {
  const para = el.children[Math.min(pos.p, el.children.length - 1)];
  if (!para) return [el, 0];
  const walker = document.createTreeWalker(para, NodeFilter.SHOW_TEXT);
  let left = pos.o;
  let last: Text | null = null;
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const t = n as Text;
    last = t;
    if (left <= t.data.length) return [t, left];
    left -= t.data.length;
  }
  return last ? [last, last.data.length] : [para, 0];
}

/** Puts the caret or selection back at these positions. */
export function writeSel(el: HTMLElement, sel: Sel): void {
  const s = window.getSelection();
  if (!s) return;
  const [an, ao] = domPoint(el, sel.a);
  const [fn, fo] = domPoint(el, sel.f);
  s.setBaseAndExtent(an, ao, fn, fo);
}
