/**
 * Boxes of text on the board (the Tt tool). A click on the board starts a box there; the letters run left to right and wrap
 * before the board's right edge (CSS max-width, see .tx-box). A floating bar over the box being edited holds the font, size,
 * bold, italic, underline, letter case, highlight, text colour, bullets, numbers and alignment (the approved render).
 *
 * The text itself is a small document (lib/math-board/textdoc.ts); this file draws it into an editable element and keeps the
 * two in step. Typing is the browser's; Enter, paste, bullets and every formatting change go through the document, so the
 * result is the same in every browser. Boxes can be selected, moved, resized and erased like any mark.
 */
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { BoardModel } from '../lib/math-board/board';
import {
  CASES, FONTS, FONT_NAMES, HIGHLIGHT_NAMES, SIZES, TEXT_COLOR_NAMES, DEFAULT_FONT, DEFAULT_SIZE, alignOf, attrsAt, attrsOf, backspaceAtStart, insertText, isCollapsed, listOf, ordered,
  caretAfter, caretAfterChange, setAlign, setAttr, setList, setLook, splitKeepingLook, insertedRange, paraText, TEXT_MARGIN, withAttr, type AttrKey, type Attrs, type Pos, type Sel, type TextBox, type TextDoc,
} from '../lib/math-board/textdoc';
import { isCanonical, parseDom, readSel, renderDoc, writeSel } from '../lib/math-board/textdom';
import { setVars } from './BoardFrame';
import { TextGlyph } from './BoardToolIcons';

/** What the boxes and the bar share: which box has the keyboard, where the caret is, and a format chosen before typing. */
interface Ctl { id: string | null; el: HTMLElement | null; sel: Sel; pending: Attrs | null; pendingAt: Pos | null; want: Sel | null }
const ZERO: Sel = { a: { p: 0, o: 0 }, f: { p: 0, o: 0 } };

interface BoxProps { box: TextBox; m: BoardModel; ctl: React.MutableRefObject<Ctl>; redraw: () => void; active: boolean; tile: () => void }

function BoxView({ box, m, ctl, redraw, active, tile }: BoxProps) {
  const ref = useRef<HTMLDivElement>(null);
  const lastDoc = useRef<TextDoc | null>(null);
  const editing = active && m.editing === box.id;
  const latest = useRef({ box, m, redraw, active, tile });
  latest.current = { box, m, redraw, active, tile };

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    setVars(el, { '--tx-x': `${box.x}px`, '--tx-y': `${box.y}px`, '--tx-s': String(box.scale) });
    if (lastDoc.current !== box.doc) {
      const before = lastDoc.current;
      renderDoc(el, box.doc);
      lastDoc.current = box.doc;
      // The caret goes back where it was (a model edit says where; undo and redo keep the end of the old selection).
      const c = ctl.current;
      const want = c.id === box.id ? (c.want ?? (document.activeElement === el ? (before ? caretAfterChange(before, box.doc, c.sel) : caretAfter(box.doc, c.sel)) : null)) : null;
      if (want) { writeSel(el, want); c.sel = want; c.want = null; }
    }
  });
  // A box that was just started (or chosen) takes the keyboard.
  // Only at the moment it starts: later redraws must not pull the keyboard back from the format bar.
  const wasEditing = useRef(false);
  useEffect(() => {
    const el = ref.current;
    if (el && editing && !wasEditing.current && document.activeElement !== el) { ctl.current.id = box.id; ctl.current.el = el; el.focus(); }
    wasEditing.current = editing;
  });

  useEffect(() => {
    const el = ref.current!;
    const doc = () => latest.current.box.doc;
    const selNow = () => readSel(el) ?? ctl.current.sel;
    /** Puts a new document in the model and the caret where it belongs once the box is redrawn. */
    const apply = (next: TextDoc, caret: Sel, step: boolean) => {
      ctl.current.want = caret;
      latest.current.m.setDoc(latest.current.box.id, next, step);
      latest.current.redraw();
    };
    const toggle = (key: 'b' | 'i' | 'u') => {
      const sel = selNow();
      if (isCollapsed(sel)) {
        const at = ordered(doc(), sel)[0];
        const base = ctl.current.pending ?? attrsAt(doc(), at);
        ctl.current.pending = withAttr(base, key, base[key] ? undefined : true);
        ctl.current.pendingAt = at;
        latest.current.redraw();
        return;
      }
      apply(setAttr(doc(), sel, key, attrsOf(doc(), sel)[key] ? undefined : true), sel, true);
    };
    const onFocus = () => {
      ctl.current.id = latest.current.box.id;
      ctl.current.el = el;
      ctl.current.sel = readSel(el) ?? ctl.current.sel;
      if (latest.current.m.editing !== latest.current.box.id) { latest.current.m.setEditing(latest.current.box.id); latest.current.redraw(); }
    };
    const onBlur = (e: FocusEvent) => {
      const to = e.relatedTarget as Node | null;
      if (to && (el.contains(to) || (to as HTMLElement).closest?.('.tx-bar'))) return;
      if (latest.current.m.editing === latest.current.box.id) { latest.current.m.setEditing(null); latest.current.redraw(); }
    };
    const onBefore = (e: InputEvent) => {
      const t = e.inputType;
      const sel = selNow();
      if (t === 'insertParagraph' || t === 'insertLineBreak') {
        e.preventDefault();
        const r = splitKeepingLook(doc(), sel, ctl.current.pending);
        ctl.current.pending = r.pending;
        ctl.current.pendingAt = r.pending ? r.at : null;
        apply(r.doc, { a: r.at, f: r.at }, true);
      } else if (t === 'insertFromPaste' || t === 'insertFromPasteAsQuotation') {
        e.preventDefault();
        const text = e.dataTransfer?.getData('text/plain') ?? '';
        if (text) { const r = insertText(doc(), sel, text, ctl.current.pending ?? undefined); ctl.current.pending = null; apply(r.doc, { a: r.at, f: r.at }, true); }
      } else if (t === 'insertFromDrop' || t === 'insertFromYank') {
        e.preventDefault();
      } else if (t === 'insertText' && ctl.current.pending && e.data) {
        e.preventDefault();
        const r = insertText(doc(), sel, e.data, ctl.current.pending);
        ctl.current.pending = null;
        apply(r.doc, { a: r.at, f: r.at }, false);
      } else if (t === 'deleteContentBackward' && isCollapsed(sel)) {
        const next = backspaceAtStart(doc(), sel.a);
        if (next) { e.preventDefault(); apply(next, sel, true); }
      } else if (t === 'historyUndo' || t === 'historyRedo') {
        // Undo and redo run from the keydown above; the browser's own never fires twice.
        e.preventDefault();
      }
    };
    // Phone keyboards that compose words (Android) type with insertCompositionText, not insertText, so a format picked at
    // the caret is kept here and given to the composed text when the word is done.
    let composing: { p: number; before: string; paras: number; look: Attrs } | null = null;
    const onCompStart = () => {
      const c = ctl.current;
      if (!c.pending) { composing = null; return; }
      const d = doc();
      const p = ordered(d, selNow())[0].p;
      composing = { p, before: paraText(d.paras[p] ?? { runs: [] }), paras: d.paras.length, look: c.pending };
    };
    const onCompEnd = () => {
      const run = composing;
      composing = null;
      if (!run) return;
      // Only the letters the keyboard added get the look: what changed on that line between the start and end of composing,
      // wherever the caret went and however much of a word the keyboard was holding. Safari can send compositionend before
      // the last input, so this waits one turn for the text to be in place.
      setTimeout(() => {
        if (latest.current.m.editing !== latest.current.box.id) return;
        const parsed = parseDom(el);
        if (parsed.paras.length !== run.paras) return;
        const added = insertedRange(run.before, paraText(parsed.paras[run.p] ?? { runs: [] }));
        if (!added) return;
        const range = { a: { p: run.p, o: added.from }, f: { p: run.p, o: added.to } };
        apply(setLook(parsed, range, run.look), readSel(el) ?? { a: range.f, f: range.f }, false);
      }, 0);
    };
    const onInput = () => {
      const parsed = parseDom(el);
      if (isCanonical(el)) lastDoc.current = parsed;
      else ctl.current.want = readSel(el) ?? ctl.current.sel;
      ctl.current.pending = null;
      latest.current.m.setDoc(latest.current.box.id, parsed);
      latest.current.redraw();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        latest.current.m.setEditing(null);
        el.blur();
        latest.current.redraw();
        latest.current.tile();
        return;
      }
      if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown'].includes(e.key)) latest.current.m.breakEdit();
      if ((e.ctrlKey || e.metaKey) && !e.altKey) {
        const k = e.key.toLowerCase();
        if (k === 'b' || k === 'i' || k === 'u') { e.preventDefault(); toggle(k); }
        if (k === 'z' || (k === 'y' && !e.shiftKey)) {
          // The model handles input, so the browser has no undo history of its own: undo and redo are ours, Mac and Windows alike.
          e.preventDefault();
          e.stopPropagation();
          if (k === 'z' && !e.shiftKey) latest.current.m.undo(); else latest.current.m.redo();
          latest.current.redraw();
        }
      }
    };
    const onSel = () => {
      const s = readSel(el);
      if (!s) return;
      const c = ctl.current;
      const same = JSON.stringify(s) === JSON.stringify(c.sel);
      c.sel = s;
      const at = ordered(doc(), s)[0];
      if (c.pending && c.pendingAt && (c.pendingAt.p !== at.p || c.pendingAt.o !== at.o || !isCollapsed(s))) c.pending = null;
      if (!same) latest.current.redraw();
    };
    el.addEventListener('focus', onFocus);
    el.addEventListener('blur', onBlur);
    el.addEventListener('beforeinput', onBefore as EventListener);
    el.addEventListener('input', onInput);
    el.addEventListener('compositionstart', onCompStart);
    el.addEventListener('compositionend', onCompEnd);
    el.addEventListener('keydown', onKey);
    const onDown = () => latest.current.m.breakEdit();
    el.addEventListener('pointerdown', onDown);
    document.addEventListener('selectionchange', onSel);
    return () => {
      el.removeEventListener('focus', onFocus);
      el.removeEventListener('blur', onBlur);
      el.removeEventListener('beforeinput', onBefore as EventListener);
      el.removeEventListener('input', onInput);
      el.removeEventListener('compositionstart', onCompStart);
      el.removeEventListener('compositionend', onCompEnd);
      el.removeEventListener('keydown', onKey);
      el.removeEventListener('pointerdown', onDown);
      document.removeEventListener('selectionchange', onSel);
    };
  }, [ctl]);

  return (
    <div
      ref={ref}
      className="tx-box"
      data-testid="text-box"
      data-id={box.id}
      data-editing={editing ? 'true' : 'false'}
      contentEditable={active}
      suppressContentEditableWarning
      spellCheck={false}
      role={active ? 'textbox' : undefined}
      aria-multiline={active ? true : undefined}
      aria-label={active ? 'Text box' : undefined}
      aria-hidden={active ? undefined : true}
      // One box has the keyboard at a time: while it does, only it is a tab stop, so Tab goes to its format bar (which follows the boxes) and Shift+Tab comes back.
      tabIndex={active && (!m.editing || m.editing === box.id) ? 0 : -1}
    />
  );
}

/** Keeps the keyboard in the box: a click on the bar never takes the focus away. */
const keep = (e: React.MouseEvent) => e.preventDefault();

const F = ({ label, pressed, onClick, children, testId, extra, menu: pop }: { label: string; pressed?: boolean; onClick: () => void; children: React.ReactNode; testId: string; extra?: Record<string, string | boolean>; menu?: React.ReactNode }) => (
  <span className="tx-wrap">
    <button type="button" className="bt-f" aria-label={label} aria-pressed={pressed} onMouseDown={keep} onClick={onClick} data-testid={testId} {...extra}>{children}</button>
    {pop}
  </span>
);

type MenuId = 'font' | 'size' | 'case' | 'hl' | 'color';

export interface BoardTextProps {
  m: BoardModel;
  redraw: () => void;
  /** The Text tool is the chosen tool: boxes can be clicked and typed in. */
  active: boolean;
}

export default function BoardText({ m, redraw, active }: BoardTextProps) {
  const ctl = useRef<Ctl>({ id: null, el: null, sel: ZERO, pending: null, pendingAt: null, want: null });
  const layerRef = useRef<HTMLDivElement>(null);
  const barRef = useRef<HTMLDivElement>(null);
  const [menu, setMenu] = useState<MenuId | null>(null);
  const tile = () => document.querySelector<HTMLElement>('[data-testid="tool-text"]')?.focus();

  // Measure every box (its size before scaling) so the Select tool and the eraser know where it is.
  useLayoutEffect(() => {
    const v = m.version;
    const layer = layerRef.current;
    const surface = layer?.closest<HTMLElement>('.mb-surface');
    let bottom = 0;
    layer?.querySelectorAll<HTMLElement>('.tx-box').forEach((el) => {
      m.measureText(el.dataset.id!, el.offsetWidth, el.offsetHeight);
      if (surface) bottom = Math.max(bottom, el.getBoundingClientRect().bottom - surface.getBoundingClientRect().top);
    });
    // Text that grows past the bottom makes the writing area taller (a custom property set through the CSSOM by setVars, not a style attribute),
    // so a long note started low on the board can be scrolled to instead of being cut off.
    const room = `${bottom > 0 ? Math.ceil(bottom + TEXT_MARGIN) : 0}px`;
    if (surface && surface.dataset.textRoom !== room) {
      surface.dataset.textRoom = room;
      setVars(surface, { '--mb-text-room': room });
    }
    if (m.version !== v) redraw();
  });
  // A narrower board wraps the text sooner: measure again.
  useEffect(() => {
    const layer = layerRef.current;
    if (!layer || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => redraw());
    ro.observe(layer);
    return () => ro.disconnect();
  }, [redraw]);

  // With the Text tool chosen and no box holding the keyboard (an undo can take the box away), Ctrl/Cmd+Z, Shift+Z and Y still work.
  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.target !== document.body) return;
      const k = e.key.toLowerCase();
      if (k !== 'z' && !(k === 'y' && !e.shiftKey)) return;
      e.preventDefault();
      if (k === 'z' && !e.shiftKey) m.undo(); else m.redo();
      redraw();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [active, m, redraw]);

  const box = active && m.editing ? m.texts.find((t) => t.id === m.editing) : undefined;
  const c = ctl.current;
  const sel = box ? (c.id === box.id ? c.sel : ZERO) : ZERO;
  const cur: Attrs = box ? (c.pending ?? attrsOf(box.doc, sel)) : {};

  // The bar floats over the box (under it when there is no room above) and stays on the board.
  useLayoutEffect(() => {
    const bar = barRef.current;
    const layer = layerRef.current;
    if (!bar || !layer || !box) return;
    const size = m.sizes.get(box.id);
    const w = layer.clientWidth;
    const x = Math.max(8, Math.min(box.x, w - bar.offsetWidth - 8));
    const above = box.y - bar.offsetHeight - 12;
    const y = above >= 8 ? above : box.y + (size ? size.h * box.scale : 28) + 12;
    setVars(bar, { '--fb-x': `${Math.round(x)}px`, '--fb-y': `${Math.round(y)}px` });
  });
  useEffect(() => { if (!box && menu) setMenu(null); }, [box, menu]);

  const edit = (fn: (d: TextDoc, s: Sel) => TextDoc) => {
    if (!box) return;
    const next = fn(box.doc, sel);
    c.want = sel;
    m.setDoc(box.id, next, true);
    c.el?.focus({ preventScroll: true });
    redraw();
  };
  /** An inline look: on a selection it changes the letters; at a caret it is remembered for what is typed next. */
  const inline = (key: AttrKey, value: unknown) => {
    if (!box) return;
    if (isCollapsed(sel)) {
      const at = ordered(box.doc, sel)[0];
      c.pending = withAttr(c.pending ?? attrsAt(box.doc, at), key, value);
      c.pendingAt = at;
      c.el?.focus({ preventScroll: true });
      redraw();
    } else edit((d, s) => setAttr(d, s, key, value));
    setMenu(null);
  };
  const flip = (key: 'b' | 'i' | 'u') => inline(key, cur[key] ? undefined : true);
  const list = box ? listOf(box.doc, sel) : undefined;
  const align = box ? alignOf(box.doc, sel) : 'left';
  const font = cur.f ?? DEFAULT_FONT;
  const size = cur.s ?? DEFAULT_SIZE;
  const caseLabel = CASES.find((k) => k.key === cur.k)?.label ?? 'As typed';

  const toggleMenu = (id: MenuId) => setMenu(menu === id ? null : id);

  return (
    <>
      <div className="tx-layer" ref={layerRef} data-testid="text-layer" data-active={active ? 'true' : 'false'}>
        {m.texts.map((t) => (<BoxView key={t.id} box={t} m={m} ctl={ctl} redraw={redraw} active={active} tile={tile} />))}
      </div>
      {box ? (
        <div
          className="tx-bar"
          ref={barRef}
          role="toolbar"
          aria-label="Text formatting"
          data-testid="text-bar"
          onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); if (menu) setMenu(null); else { c.el?.focus(); } } }}
          onBlur={(e) => {
            const to = e.relatedTarget as Node | null;
            if (!to || (!e.currentTarget.contains(to) && !c.el?.contains(to))) { m.setEditing(null); redraw(); }
          }}
        >
          <F label={`Font, ${FONT_NAMES[font]}`} onClick={() => toggleMenu('font')} testId="tx-font" extra={{ 'data-wide': true, 'data-f': font, 'aria-haspopup': 'true', 'aria-expanded': menu === 'font' }} menu={menu === 'font' ? (
              <span className="tx-menu" role="group" aria-label="Fonts">
                {FONTS.map((k) => (<button type="button" key={k} className="bt-f" data-f={k} aria-pressed={font === k} onMouseDown={keep} onClick={() => inline('f', k === DEFAULT_FONT ? undefined : k)} data-testid={`tx-font-${k}`}>{FONT_NAMES[k]}</button>))}
              </span>
            ) : null}>
            {FONT_NAMES[font]}<TextGlyph name="chevron" className="tx-chev" />
          </F>
          <F label={`Text size, ${size}`} onClick={() => toggleMenu('size')} testId="tx-size" extra={{ 'data-mid': true, 'aria-haspopup': 'true', 'aria-expanded': menu === 'size' }} menu={menu === 'size' ? (
              <span className="tx-menu" role="group" aria-label="Sizes">
                {SIZES.map((n) => (<button type="button" key={n} className="bt-f" aria-pressed={size === n} onMouseDown={keep} onClick={() => inline('s', n === DEFAULT_SIZE ? undefined : n)} data-testid={`tx-size-${n}`}>{n}</button>))}
              </span>
            ) : null}>
            {size}<TextGlyph name="chevron" className="tx-chev" />
          </F>
          <div className="tx-vr" aria-hidden="true" />
          <F label="Bold" pressed={cur.b === true} onClick={() => flip('b')} testId="tx-bold"><span className="tx-bold" aria-hidden="true">B</span></F>
          <F label="Italic" pressed={cur.i === true} onClick={() => flip('i')} testId="tx-italic"><span className="tx-ital" aria-hidden="true">I</span></F>
          <F label="Underline" pressed={cur.u === true} onClick={() => flip('u')} testId="tx-underline"><span className="tx-und" aria-hidden="true">U</span></F>
          <F label={`Letter case, ${caseLabel}`} onClick={() => toggleMenu('case')} testId="tx-case" extra={{ 'data-mid': true, 'aria-haspopup': 'true', 'aria-expanded': menu === 'case' }} menu={menu === 'case' ? (
              <span className="tx-menu" role="group" aria-label="Letter case">
                {CASES.map((k) => (<button type="button" key={k.label} className="bt-f" aria-pressed={cur.k === k.key} onMouseDown={keep} onClick={() => inline('k', k.key)} data-testid={`tx-case-${k.key ?? 'none'}`}>{k.label}</button>))}
              </span>
            ) : null}>
            <span aria-hidden="true">Aa</span><TextGlyph name="chevron" className="tx-chev" />
          </F>
          <div className="tx-vr" aria-hidden="true" />
          <F label="Highlight" onClick={() => toggleMenu('hl')} testId="tx-highlight" extra={{ 'data-stack': true, 'aria-haspopup': 'true', 'aria-expanded': menu === 'hl' }} menu={menu === 'hl' ? (
              <span className="tx-menu" data-row role="group" aria-label="Highlight colours">
                {HIGHLIGHT_NAMES.map((n, i) => (<button type="button" key={n} className="bt-f" aria-label={n} aria-pressed={cur.h === i} onMouseDown={keep} onClick={() => inline('h', i)} data-testid={`tx-hl-${i}`}><span className="tx-swatch" data-hl={i} aria-hidden="true" /></button>))}
                <button type="button" className="bt-f" aria-label="No highlight" onMouseDown={keep} onClick={() => inline('h', undefined)} data-testid="tx-hl-none">None</button>
              </span>
            ) : null}>
            <TextGlyph name="highlight" className="tx-hl" /><span className="tx-swatch" data-hl={cur.h ?? 0} aria-hidden="true" />
          </F>
          <F label="Text colour" onClick={() => toggleMenu('color')} testId="tx-color" extra={{ 'data-stack': true, 'aria-haspopup': 'true', 'aria-expanded': menu === 'color' }} menu={menu === 'color' ? (
              <span className="tx-menu" data-row role="group" aria-label="Text colours">
                {TEXT_COLOR_NAMES.map((n, i) => (<button type="button" key={n} className="bt-f" aria-label={n} aria-pressed={(cur.c ?? 0) === i} onMouseDown={keep} onClick={() => inline('c', i === 0 ? undefined : i)} data-testid={`tx-color-${i}`}><span className="tx-swatch" data-c={i} aria-hidden="true" /></button>))}
              </span>
            ) : null}>
            <span className="tx-A" aria-hidden="true">A</span><span className="tx-swatch" data-c={cur.c ?? 0} aria-hidden="true" />
          </F>
          <div className="tx-vr" aria-hidden="true" />
          <F label="Bulleted list" pressed={list === 'bullet'} onClick={() => edit((d, s) => setList(d, s, 'bullet'))} testId="tx-bullets"><TextGlyph name="bullets" /></F>
          <F label="Numbered list" pressed={list === 'number'} onClick={() => edit((d, s) => setList(d, s, 'number'))} testId="tx-numbers"><TextGlyph name="numbers" /></F>
          <F label="Align left" pressed={align === 'left'} onClick={() => edit((d, s) => setAlign(d, s, 'left'))} testId="tx-left"><TextGlyph name="left" /></F>
          <F label="Align centre" pressed={align === 'center'} onClick={() => edit((d, s) => setAlign(d, s, 'center'))} testId="tx-centre"><TextGlyph name="centre" /></F>
        </div>
      ) : null}
    </>
  );
}
