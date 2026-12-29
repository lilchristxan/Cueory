import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type MouseEvent, type PointerEvent } from 'react';
import '../styles/diagram.css';
import {
  addLink, addShape, currentDashed, currentHead, cycleHead, duplicateShape, emptyDiagram, makeShape, moveShape, removeSelection, reorder,
  resizeBy, resizeShape, setShapeText, setSwatch, shapeById, toggleDashed,
  type Diagram, type Handle, type Selection, type Shape, type ShapeKind,
} from './diagram';
import { canRedo, canUndo, commit, redo, startHistory, undo, type History } from './diagramhistory';
import { GRID, ZOOM_STEP, borderPoint, bounds, centre, clampZoom, fitView, shapeAt, snap, toWorld, zoomAt, type Point, type View } from './diagramgeometry';
import { exampleFor } from './diagramsample';
import { saveAction, SIGN_IN_HREF } from './diagramsave';
import { parseDrawioXml, toDrawioXml } from './diagramdrawio';
import { useStudySetDialog } from './studyset/useStudySetDialog';
import type { SessionState } from './supabaseclient';
import type { Template } from './diagramtemplates';
import { TemplateChooser } from './DiagramTemplates.tsx';
import { FormatControls, OutlineText, Panel, PhoneToolbar, Rail, Sheet, currentSwatch, type Controls, type SheetItem } from './DiagramChrome';
import { Icon } from './DiagramIcons';
import { DiagramWorld, type Editing, type EditEnd, type Rubber } from './DiagramWorld';

export interface EditorProps {
  /** The title on the phone's top bar. */
  title: string;
  /** The name of the page this one sits under, for the desktop breadcrumb. */
  parent: string;
  backHref: string;
  initial?: Diagram;
}

type Tool = 'select' | 'connect';
type SheetName = 'none' | 'add' | 'colour' | 'more';
type Gesture =
  | { type: 'move'; id: string; start: Point; orig: Shape; moved: boolean; wasSelected: boolean; cell?: number }
  | { type: 'resize'; id: string; handle: Handle; start: Point; orig: Shape }
  | { type: 'pan'; startX: number; startY: number; view: View }
  | { type: 'pinch'; dist: number; mid: Point; view: View }
  | { type: 'connect'; from: string; moved: boolean };

const DRAG_SLOP = 4;

function moveAtPointer(base: Diagram, gesture: Extract<Gesture, { type: 'move' }>, point: Point, zoom: number): Diagram | null {
  const dx = point.x - gesture.start.x;
  const dy = point.y - gesture.start.y;
  if (!gesture.moved && Math.hypot(dx, dy) * zoom < DRAG_SLOP) return null;
  const { orig, id } = gesture;
  return moveShape(base, id, snap(orig.x + dx) - orig.x, snap(orig.y + dy) - orig.y);
}

/** The diagram with the shape resized to `point`, or null when that leaves its size as it was: a click on a handle is not a change to undo. */
export function resizeAtPointer(base: Diagram, gesture: Extract<Gesture, { type: 'resize' }>, point: Point): Diagram | null {
  const { id, orig, handle, start } = gesture;
  const next = resizeShape(base, id, orig, handle, snap(point.x - start.x), snap(point.y - start.y));
  const shape = shapeById(next, id);
  return shape && shape.w === orig.w && shape.h === orig.h ? null : next;
}

const NUDGE_FORMAT_W = 336;
const NUDGE_FORMAT_H = 60;
const FORMAT_GAP = 16;
const EDGE = 8;

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
const dist = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

export default function DiagramEditor({ title, parent, backHref, initial }: EditorProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLDivElement>(null);
  const [phone, setPhone] = useState(false);
  const [size, setSize] = useState({ w: 0, h: 0 });
  // ?example=making-tea opens the everyday example from the approved renderings (read once; nothing is stored).
  const example = useRef(exampleFor(new URLSearchParams(window.location.search).get('example')));
  const histRef = useRef<History<Diagram>>(startHistory(initial ?? example.current ?? emptyDiagram()));
  // A new organizer opens on "Start from a template"; an example or a given diagram goes straight to the canvas.
  const [chooser, setChooser] = useState(() => !initial && !example.current);
  const [chooserModal, setChooserModal] = useState(false);
  const chooserWasOpenRef = useRef(chooser);
  const chooserReturnFocusRef = useRef<HTMLElement | null>(null);
  const [fitTick, setFitTick] = useState(0);
  const appRef = useRef<HTMLDivElement>(null);
  const [hist, setHist] = useState(histRef.current);
  const [draft, setDraft] = useState<Diagram | null>(null);
  const [selection, setSelection] = useState<Selection>(null);
  const [tool, setTool] = useState<Tool>('select');
  const [source, setSource] = useState<string | null>(null);
  const [rubber, setRubber] = useState<Rubber | null>(null);
  const [hover, setHover] = useState<string | null>(null);
  const [view, setView] = useState<View>({ x: 0, y: 0, zoom: 1 });
  const [editing, setEditing] = useState<Editing | null>(null);
  const [panel, setPanel] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [sheet, setSheet] = useState<SheetName>('none');
  const [said, setSaid] = useState('');
  const [session, setSession] = useState<SessionState | null | undefined>(undefined);
  const gesture = useRef<Gesture | null>(null);
  const pointers = useRef(new Map<number, Point>());
  const focusAfter = useRef<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const moreRef = useRef<HTMLDivElement>(null);
  const moreButtonRef = useRef<HTMLButtonElement>(null);
  const moreMenuRef = useRef<HTMLDivElement>(null);

  const closeMoreMenu = useCallback((refocus: boolean) => {
    setMoreOpen(false);
    if (refocus) moreButtonRef.current?.focus();
  }, []);

  useEffect(() => {
    if (!moreOpen) return;
    moreMenuRef.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
    const onPointerDown = (e: Event) => {
      const target = e.target as Node;
      if (moreMenuRef.current?.contains(target) || moreButtonRef.current?.contains(target)) return;
      setMoreOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [moreOpen]);

  const moreMenuKeys = (event: KeyboardEvent<HTMLDivElement>) => {
    const items = Array.from(moreMenuRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? []);
    const at = items.indexOf(document.activeElement as HTMLElement);
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      closeMoreMenu(true);
    } else if (event.key === 'Tab') {
      closeMoreMenu(false);
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      items[(at + (event.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length]?.focus();
    } else if (event.key === 'Home' || event.key === 'End') {
      event.preventDefault();
      items[event.key === 'Home' ? 0 : items.length - 1]?.focus();
    }
  };

  const diagram = draft ?? hist.present;
  const viewRef = useRef(view); viewRef.current = view;
  const sizeRef = useRef(size); sizeRef.current = size;
  const selRef = useRef(selection); selRef.current = selection;
  const phoneRef = useRef(phone); phoneRef.current = phone;

  /** Every change goes through here, so Undo and Redo see it. `merge` joins a run of changes into one Undo step. */
  const apply = useCallback((fn: (d: Diagram) => Diagram, merge: string | null = null) => {
    histRef.current = commit(histRef.current, fn(histRef.current.present), merge);
    setHist(histRef.current);
  }, []);
  const say = (text: string) => setSaid(text);

  // Layout and size: the stylesheet decides phone or desktop; this reads its answer and the canvas size.
  useLayoutEffect(() => {
    const root = rootRef.current!, canvas = canvasRef.current!;
    const measure = () => {
      setPhone(getComputedStyle(root).getPropertyValue('--dg-layout').trim() === 'phone');
      const r = canvas.getBoundingClientRect();
      setSize({ w: r.width, h: r.height });
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(root); ro.observe(canvas);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    let live = true;
    import('./supabaseclient').then((m) => m.getSessionState()).then((s) => { if (live) setSession(s); }).catch(() => { if (live) setSession(null); });
    return () => { live = false; };
  }, []);

  useEffect(() => {
    if (focusAfter.current) {
      const el = canvasRef.current?.querySelector<HTMLElement>(`[data-shape="${CSS.escape(focusAfter.current)}"]`);
      el?.focus({ preventScroll: true });
      focusAfter.current = null;
    }
  });

  const local = (e: { clientX: number; clientY: number }): Point => {
    const r = canvasRef.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  // Wheel: scroll pans, Ctrl or Cmd with the wheel (and a trackpad pinch) zooms about the pointer.
  useEffect(() => {
    const canvas = canvasRef.current!;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const v = viewRef.current;
      if (e.ctrlKey || e.metaKey) setView(zoomAt(v, v.zoom * Math.exp(-e.deltaY * 0.01), local(e)));
      else setView({ ...v, x: v.x - e.deltaX, y: v.y - e.deltaY });
    };
    canvas.addEventListener('wheel', onWheel, { passive: false });
    return () => canvas.removeEventListener('wheel', onWheel);
  }, []);

  // Keep the editor inert on the initial chooser screen and while the reopened modal is active.
  useLayoutEffect(() => {
    const app = appRef.current;
    if (app) app.inert = chooser;
    if (chooser) {
      chooserWasOpenRef.current = true;
      return;
    }
    if (!chooserWasOpenRef.current) return;
    chooserWasOpenRef.current = false;
    const opener = chooserReturnFocusRef.current;
    chooserReturnFocusRef.current = null;
    if (opener?.isConnected) opener.focus({ preventScroll: true });
    if (!opener || document.activeElement !== opener) canvasRef.current?.focus({ preventScroll: true });
  }, [chooser]);
  useEffect(() => { if (fitTick) setView(fitView(histRef.current.present, sizeRef.current)); }, [fitTick]);

  const openTemplateChooser = (event: MouseEvent<HTMLButtonElement>) => {
    // Pointer activation need not focus a button in every browser. Remember the actual trigger.
    const opener = event.currentTarget;
    chooserReturnFocusRef.current = appRef.current?.contains(opener) ? opener : null;
    chooserWasOpenRef.current = true;
    setChooserModal(true);
    setChooser(true);
  };

  const applyTemplate = (t: Template) => {
    // One undoable step: Undo brings back whatever was on the canvas before.
    apply(() => t.diagram());
    setSelection(null); setTool('select'); setSource(null); setRubber(null); setSheet('none'); setEditing(null);
    setPanel(false); setChooser(false); setFitTick((n) => n + 1);
    say(t.id === 'blank' ? 'Blank canvas.' : `${t.name} template added.`);
  };
  const exportPng = async () => {
    say('Exporting.');
    // The picture code loads on the first export, so the page itself stays small.
    const ok = await import('./diagramdownload').then(({ downloadPng }) => downloadPng(histRef.current.present, title, rootRef.current!)).catch(() => false);
    say(ok ? 'Exported as a PNG.' : 'The picture could not be made.');
  };

  // ---------- Actions ----------
  const select = (s: Selection) => { setSelection(s); setSheet('none'); };
  const stepZoom = (dir: 1 | -1) => setView((v) => zoomAt(v, v.zoom + dir * ZOOM_STEP, { x: sizeRef.current.w / 2, y: sizeRef.current.h / 2 }));
  const fit = () => setView(fitView(diagram, size));
  const doUndo = () => {
    if (!canUndo(histRef.current)) return;
    histRef.current = undo(histRef.current); setHist(histRef.current); setSelection(null); say('Undone.');
  };
  const doRedo = () => {
    if (!canRedo(histRef.current)) return;
    histRef.current = redo(histRef.current); setHist(histRef.current); setSelection(null); say('Redone.');
  };

  const addKind = (kind: ShapeKind) => {
    const v = viewRef.current;
    const mid = toWorld({ x: sizeRef.current.w / 2, y: sizeRef.current.h / 2 }, v);
    const base = histRef.current.present;
    let at = { x: snap(mid.x), y: snap(mid.y) };
    const shape0 = makeShape(base, kind, at, phoneRef.current);
    // Do not stack a new shape exactly on an old one: step down and right until the spot is free.
    let shape = shape0;
    for (let i = 0; i < 40 && base.shapes.some((s) => s.x === shape.x && s.y === shape.y); i++) {
      at = { x: at.x + GRID * 3, y: at.y + GRID * 3 };
      shape = makeShape(base, kind, at, phoneRef.current);
    }
    apply((d) => addShape(d, shape));
    setSelection({ type: 'shape', id: shape.id });
    setTool('select'); setSource(null); setSheet('none');
    focusAfter.current = shape.id;
    if (kind === 'text') setEditing({ id: shape.id });
    say(`Added ${kind === 'text' ? 'text' : 'a shape'}.`);
  };

  const createLink = (from: string, to: string) => {
    const made = addLink(histRef.current.present, from, to);
    setSource(null); setRubber(null);
    if (!made) { say('Those shapes are already linked.'); return; }
    apply(() => made.diagram);
    const a = shapeById(made.diagram, from), b = shapeById(made.diagram, to);
    say(`Linked ${a?.text || 'shape'} to ${b?.text || 'shape'}.`);
    setSelection({ type: 'link', id: made.id });
  };

  const pickForConnect = (id: string) => {
    if (source === null) { setSource(id); say('Link starts here. Choose the shape it points to.'); }
    else if (source === id) { setSource(null); say('Link cancelled.'); }
    else createLink(source, id);
  };

  const setConnect = (on: boolean) => {
    setTool(on ? 'connect' : 'select'); setSource(null); setRubber(null); setSheet('none');
    say(on ? 'Connect mode on. Choose where the link starts.' : 'Connect mode off.');
  };

  const remove = () => {
    if (!selRef.current) return;
    apply((d) => removeSelection(d, selRef.current));
    setSelection(null); setSheet('none'); say('Deleted.');
  };
  const duplicate = () => {
    const sel = selRef.current;
    if (sel?.type !== 'shape') return;
    const made = duplicateShape(histRef.current.present, sel.id);
    if (!made) return;
    apply(() => made.diagram); setSelection({ type: 'shape', id: made.id }); focusAfter.current = made.id; say('Duplicated.');
  };
  const reorderSel = (step: 1 | -1) => {
    const sel = selRef.current;
    if (sel?.type === 'shape') { apply((d) => reorder(d, sel.id, step)); say(step === 1 ? 'Brought forward.' : 'Sent backward.'); }
  };

  const onEditEnd = (end: EditEnd) => {
    const cur = editing;
    setEditing(null);
    if (!cur) return;
    const nextCell = end?.how === 'tab' && cur.cell !== undefined ? cur.cell + 1 : undefined;
    const canAdvance = nextCell !== undefined && shapeById(histRef.current.present, cur.id)?.cells?.[nextCell] !== undefined;
    if (!canAdvance) focusAfter.current = cur.id;
    if (end) apply((d) => setShapeText(d, cur.id, end.text, cur.cell));
    if (canAdvance && nextCell !== undefined) setEditing({ id: cur.id, cell: nextCell });
  };
  const startEdit = (id: string, cell?: number) => {
    const s = shapeById(histRef.current.present, id);
    if (!s) return;
    setSheet('none');
    setEditing({ id, ...(s.kind === 'table' ? { cell: cell ?? 0 } : {}) });
  };

  // ---------- Pointer gestures ----------
  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement;
    if (target.closest('[contenteditable="true"]')) return;
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    canvasRef.current!.setPointerCapture(e.pointerId);
    const p = local(e);
    pointers.current.set(e.pointerId, p);
    const v = viewRef.current;
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      setDraft(null);
      gesture.current = { type: 'pinch', dist: dist(a!, b!), mid: { x: (a!.x + b!.x) / 2, y: (a!.y + b!.y) / 2 }, view: v };
      return;
    }
    const w = toWorld(p, v);
    const handleEl = target.closest<HTMLElement>('[data-h]');
    const originEl = target.closest<HTMLElement>('[data-origin]');
    const shapeEl = target.closest<HTMLElement>('[data-shape]');
    const linkEl = target.closest<SVGElement>('[data-link]');
    const d = histRef.current.present;
    if (handleEl && shapeEl) {
      const id = shapeEl.dataset.shape!;
      const orig = shapeById(d, id);
      if (orig) gesture.current = { type: 'resize', id, handle: handleEl.dataset.h as Handle, start: w, orig };
      return;
    }
    if (originEl && source) {
      gesture.current = { type: 'connect', from: source, moved: false };
      setRubber({ from: source, to: w, over: null });
      return;
    }
    if (shapeEl) {
      const id = shapeEl.dataset.shape!;
      const orig = shapeById(d, id);
      if (!orig) return;
      if (tool === 'connect') {
        if (source && source !== id) { createLink(source, id); return; }
        if (source === id) { setSource(null); say('Link cancelled.'); return; }
        setSource(id); say('Link starts here. Choose the shape it points to.');
        gesture.current = { type: 'connect', from: id, moved: false };
        return;
      }
      const wasSelected = selRef.current?.type === 'shape' && selRef.current.id === id;
      const cellEl = target.closest<HTMLElement>('[data-cell]');
      select({ type: 'shape', id });
      shapeEl.focus({ preventScroll: true });
      gesture.current = { type: 'move', id, start: w, orig, moved: false, wasSelected, ...(cellEl ? { cell: Number(cellEl.dataset.cell) } : {}) };
      return;
    }
    if (linkEl && tool === 'select') {
      select({ type: 'link', id: linkEl.dataset.link! });
      (linkEl as unknown as HTMLElement).focus?.({ preventScroll: true });
      return;
    }
    // Empty canvas: clear the selection and drag to pan.
    if (tool === 'select') select(null);
    setSheet('none');
    canvasRef.current!.dataset.panning = '';
    gesture.current = { type: 'pan', startX: p.x, startY: p.y, view: v };
  };

  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const p = local(e);
    if (pointers.current.has(e.pointerId)) pointers.current.set(e.pointerId, p);
    const g = gesture.current;
    const v = viewRef.current;
    const w = toWorld(p, v);
    if (!g) {
      if (tool === 'connect') {
        const over = shapeAt(histRef.current.present, w)?.id ?? null;
        setHover((h) => (h === over ? h : over));
      }
      return;
    }
    const base = histRef.current.present;
    if (g.type === 'pinch') {
      if (pointers.current.size < 2) return;
      const [a, b] = [...pointers.current.values()];
      const mid = { x: (a!.x + b!.x) / 2, y: (a!.y + b!.y) / 2 };
      const z = clampZoom(g.view.zoom * (dist(a!, b!) / (g.dist || 1)));
      const anchor = toWorld(g.mid, g.view);
      setView({ zoom: z, x: mid.x - anchor.x * z, y: mid.y - anchor.y * z });
    } else if (g.type === 'pan') {
      setView({ ...g.view, x: g.view.x + p.x - g.startX, y: g.view.y + p.y - g.startY });
    } else if (g.type === 'move') {
      const next = moveAtPointer(base, g, w, v.zoom);
      if (!next) return;
      g.moved = true;
      setDraft(next);
    } else if (g.type === 'resize') {
      setDraft(resizeAtPointer(base, g, w));
    } else if (g.type === 'connect') {
      if (!g.moved && Math.hypot(...[w.x - centre(shapeById(base, g.from)!).x, w.y - centre(shapeById(base, g.from)!).y]) * v.zoom < DRAG_SLOP * 4) return;
      g.moved = true;
      const over = shapeAt(base, w)?.id;
      const hit = over && over !== g.from ? shapeById(base, over) : undefined;
      setRubber({ from: g.from, to: hit ? borderPoint(hit, centre(shapeById(base, g.from)!)) : w, over: hit ? hit.id : null });
    }
  };

  const endGesture = (e: PointerEvent<HTMLDivElement>) => {
    pointers.current.delete(e.pointerId);
    const g = gesture.current;
    delete canvasRef.current!.dataset.panning;
    if (!g) return;
    if (g.type === 'pinch') { if (pointers.current.size < 2) gesture.current = null; return; }
    gesture.current = null;
    if (g.type === 'move' || g.type === 'resize') {
      // A browser may deliver pointerup before the last preview has rendered.
      const view = viewRef.current;
      const next = g.type === 'move' && e.type === 'pointerup'
        ? moveAtPointer(histRef.current.present, g, toWorld(local(e), view), view.zoom)
        : g.type === 'resize' && e.type === 'pointerup'
          ? resizeAtPointer(histRef.current.present, g, toWorld(local(e), view))
          // The system took the pointer away: nothing was released, so the shape goes back with nothing to undo.
          : null;
      if (next) apply(() => next);
      setDraft(null);
      // A second tap on a shape that was already selected starts editing its text: the touch way to double-click.
      if (g.type === 'move' && !next && !g.moved && g.wasSelected && e.pointerType === 'touch' && e.type === 'pointerup') {
        startEdit(g.id, g.cell);
      }
    } else if (g.type === 'connect') {
      const over = rubber?.over;
      setRubber(null);
      if (over && e.type === 'pointerup') createLink(g.from, over);
    }
  };

  const onDoubleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const t = e.target as HTMLElement;
    const shapeEl = t.closest<HTMLElement>('[data-shape]');
    if (!shapeEl || tool === 'connect' || t.closest('[data-h]')) return;
    const cellEl = t.closest<HTMLElement>('[data-cell]');
    startEdit(shapeEl.dataset.shape!, cellEl ? Number(cellEl.dataset.cell) : undefined);
  };

  // ---------- Keyboard ----------
  // The canvas itself is focusable so the view has a keyboard route: arrows pan, plus and minus zoom, 0 fits.
  const onCanvasKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.target !== e.currentTarget || e.ctrlKey || e.metaKey || e.altKey) return;
    const step = GRID * 5;
    if (e.key.startsWith('Arrow')) {
      e.preventDefault();
      const dx = e.key === 'ArrowLeft' ? step : e.key === 'ArrowRight' ? -step : 0;
      const dy = e.key === 'ArrowUp' ? step : e.key === 'ArrowDown' ? -step : 0;
      setView((v) => ({ ...v, x: v.x + dx, y: v.y + dy }));
    } else if (e.key === '+' || e.key === '=') { e.preventDefault(); stepZoom(1); }
    else if (e.key === '-') { e.preventDefault(); stepZoom(-1); }
    else if (e.key === '0') { e.preventDefault(); fit(); }
  };

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (chooser) {
      e.stopPropagation();
      if (e.key === 'Escape') {
        e.preventDefault();
        setChooser(false);
      }
      return;
    }
    if (editing) return;
    const t = e.target as HTMLElement;
    if (t.closest('input, textarea, [contenteditable="true"]')) return;
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); if (e.shiftKey) doRedo(); else doUndo(); return; }
    if (mod && e.key.toLowerCase() === 'y') { e.preventDefault(); doRedo(); return; }
    if (e.key === 'Escape') {
      if (sheet !== 'none') setSheet('none');
      else if (source || tool === 'connect') setConnect(false);
      else setSelection(null);
      return;
    }
    if (!canvasRef.current?.contains(t)) return;
    const shapeEl = t.closest<HTMLElement>('[data-shape]');
    const linkEl = t.closest<SVGElement>('[data-link]');
    if (e.key === 'Delete' || e.key === 'Backspace') {
      if (!shapeEl && !linkEl) return;
      e.preventDefault();
      const sel: Selection = shapeEl ? { type: 'shape', id: shapeEl.dataset.shape! } : { type: 'link', id: (linkEl as SVGElement).dataset.link! };
      apply((d) => removeSelection(d, sel)); setSelection(null); say('Deleted.');
      (canvasRef.current as HTMLElement).querySelector<HTMLElement>('[data-shape]')?.focus({ preventScroll: true });
      return;
    }
    if (e.key === 'Enter' || e.key === ' ') {
      if (shapeEl) {
        e.preventDefault();
        const id = shapeEl.dataset.shape!;
        if (tool === 'connect') pickForConnect(id);
        else if (e.key === 'Enter') { select({ type: 'shape', id }); startEdit(id); }
        else select({ type: 'shape', id });
      } else if (linkEl) { e.preventDefault(); select({ type: 'link', id: linkEl.dataset.link! }); }
      return;
    }
    if (shapeEl && e.key.startsWith('Arrow')) {
      e.preventDefault();
      const id = shapeEl.dataset.shape!;
      const dx = e.key === 'ArrowLeft' ? -GRID : e.key === 'ArrowRight' ? GRID : 0;
      const dy = e.key === 'ArrowUp' ? -GRID : e.key === 'ArrowDown' ? GRID : 0;
      select({ type: 'shape', id });
      if (e.shiftKey) apply((d) => resizeBy(d, id, dx, dy), `resize:${id}`);
      else apply((d) => moveShape(d, id, dx, dy), `nudge:${id}`);
    }
  };

  // ---------- Derived view data ----------
  const sel = selection;
  const selShape = sel?.type === 'shape' ? shapeById(diagram, sel.id) : undefined;
  const controls: Controls | null = sel ? {
    swatch: currentSwatch(diagram, sel), dashed: currentDashed(diagram, sel), head: currentHead(diagram, sel),
    onSwatch: (s) => apply((d) => setSwatch(d, selRef.current, s)),
    onDashed: () => apply((d) => toggleDashed(d, selRef.current)),
    onHead: () => apply((d) => cycleHead(d, selRef.current)),
  } : null;

  // Where the floating bar sits: centred above the selection, or below it when there is no room above.
  const anchor = (): { left: number; top: number } | null => {
    if (!sel) return null;
    let box: { x: number; y: number; w: number; h: number } | null = null;
    if (selShape) box = selShape;
    else {
      const l = diagram.links.find((k) => k.id === sel.id);
      const a = l && shapeById(diagram, l.from), b = l && shapeById(diagram, l.to);
      if (a && b) box = bounds({ shapes: [a, b], links: [] });
    }
    if (!box) return null;
    const cx = (box.x + box.w / 2) * view.zoom + view.x;
    const top = box.y * view.zoom + view.y - NUDGE_FORMAT_H - FORMAT_GAP;
    const below = (box.y + box.h) * view.zoom + view.y + FORMAT_GAP;
    return {
      left: clamp(cx - NUDGE_FORMAT_W / 2, EDGE, Math.max(EDGE, size.w - NUDGE_FORMAT_W - EDGE)),
      top: top >= EDGE ? top : Math.min(below, Math.max(EDGE, size.h - NUDGE_FORMAT_H - EDGE)),
    };
  };
  const pos = !phone && !editing ? anchor() : null;
  const canvasVars = {
    '--dg-zoom': view.zoom, '--dg-pan-x': `${view.x}px`, '--dg-pan-y': `${view.y}px`, '--dg-inv': 1 / view.zoom,
  } as CSSProperties;
  const percent = Math.round(view.zoom * 100);
  const action = session === undefined ? null : saveAction(session);
  const panelText = selShape && selShape.kind !== 'table' ? selShape.text : null;
  const actions: SheetItem[] = selShape
    ? [
      { label: 'Duplicate', icon: 'duplicate', onClick: duplicate },
      { label: 'Bring forward', icon: 'forward', onClick: () => reorderSel(1) },
      { label: 'Send backward', icon: 'backward', onClick: () => reorderSel(-1) },
      { label: 'Delete', icon: 'delete', onClick: remove },
    ]
    : [{ label: 'Delete', icon: 'delete', onClick: remove }];

  const signIn = action === 'sign-in' ? (
    <a className="dg-action" href={SIGN_IN_HREF} aria-label="Sign in to save">
      <Icon name="arrow" size={20} /><span className="dg-action-full">Sign in to save</span><span className="dg-action-compact" aria-hidden="true">Sign in</span>
    </a>
  ) : null;

  const exportDrawio = () => {
    const xml = toDrawioXml(diagram);
    const blob = new Blob([xml], { type: 'application/xml' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'organizer.drawio';
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
    say('Exported organizer.drawio.');
  };

  const importDrawio = async (file: File | undefined) => {
    if (!file) return;
    const text = await file.text();
    const result = parseDrawioXml(text);
    if ('error' in result) {
      say(result.error);
      return;
    }
    apply(() => result.diagram);
    setSelection(null);
    setEditing(null);
    setView(fitView(result.diagram, sizeRef.current));
    say(`Imported ${result.diagram.shapes.length} shapes.`);
  };

  const studySet = useStudySetDialog('diagram', {
    current: { diagrams: [{ id: 'diag-1', title, diagram }] },
    // A link cannot be there without shapes.
    hasExistingWork: diagram.shapes.length > 0,
    returnFocus: moreButtonRef,
    onImport: ({ diagrams }) => {
      const chosen = diagrams[0];
      if (!chosen) return 'This study set has no diagrams to open.';
      apply(() => chosen.diagram);
      setSelection(null);
      setEditing(null);
      setTool('select');
      setSource(null);
      setRubber(null);
      setView(fitView(chosen.diagram, sizeRef.current));
      say(`Imported ${chosen.diagram.shapes.length} shapes.`);
    },
  }, !chooser);
  // The sheet's own button goes away with the sheet, so focus is put on More, which is where the window gives it back.
  const openStudySet = (tab: 'file' | 'export') => {
    rootRef.current?.querySelector<HTMLElement>('.dg-toolbar [aria-label="More"]')?.focus();
    setSheet('none');
    studySet.open({ tab });
  };

  return (
    <div ref={rootRef} className="dg-root" data-layout={phone ? 'phone' : 'desktop'} onKeyDown={onKeyDown}>
      <div ref={appRef} className="dg-app">
      <header className="dg-bar">
        {phone ? (
          <>
            <a className="dg-btn" href={backHref} aria-label="Back to lesson"><Icon name="back" /></a>
            <p className="dg-title">{title}</p>
            <button type="button" className="dg-chip" aria-label={`Zoom level, ${percent} percent. Fit to screen`} onClick={fit}>{percent}%</button>
            <button type="button" className="dg-btn" aria-label="Export PNG" disabled={diagram.shapes.length === 0} onClick={exportPng}><Icon name="download" /></button>
          </>
        ) : (
          <>
            <div className="dg-bar-side">
              <a className="dg-btn" href={backHref} aria-label="Back to lesson"><Icon name="back" /></a>
              <nav className="dg-crumb" aria-label="Breadcrumb"><span>{parent}</span><span aria-hidden="true">/</span><span aria-current="page">Organizer</span></nav>
            </div>
            <div className="dg-bar-mid">
              <button type="button" className="dg-btn" aria-label="Undo" disabled={!canUndo(hist)} onClick={doUndo}><Icon name="undo" /></button>
              <button type="button" className="dg-btn" aria-label="Redo" disabled={!canRedo(hist)} onClick={doRedo}><Icon name="redo" /></button>
              <div className="dg-divider" aria-hidden="true" />
              <button type="button" className="dg-btn" aria-label="Zoom out" disabled={view.zoom <= 0.25} onClick={() => stepZoom(-1)}><Icon name="minus" /></button>
              <button type="button" className="dg-btn dg-btn-zoom" aria-label={`Zoom level, ${percent} percent. Reset zoom`} onClick={() => setView((v) => zoomAt(v, 1, { x: size.w / 2, y: size.h / 2 }))}>{percent}%</button>
              <button type="button" className="dg-btn" aria-label="Zoom in" disabled={view.zoom >= 2} onClick={() => stepZoom(1)}><Icon name="plus" /></button>
              <button type="button" className="dg-btn" aria-label="Fit to screen" onClick={fit}><Icon name="fit" /></button>
            </div>
            <div className="dg-bar-side" data-end>
              <div className="dg-more-wrap" ref={moreRef}>
                <button
                  ref={moreButtonRef}
                  type="button"
                  className="dg-action dg-more-btn"
                  aria-label="Diagram file"
                  aria-haspopup="menu"
                  aria-expanded={moreOpen}
                  onClick={() => setMoreOpen((open) => !open)}
                >
                  <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
                    <circle cx="6" cy="12" r="1.75" fill="currentColor" />
                    <circle cx="12" cy="12" r="1.75" fill="currentColor" />
                    <circle cx="18" cy="12" r="1.75" fill="currentColor" />
                  </svg>
                </button>
                {moreOpen && (
                  <div ref={moreMenuRef} className="dg-more-menu" role="menu" onKeyDown={moreMenuKeys}>
                    <button
                      type="button"
                      role="menuitem"
                      className="dg-more-item"
                      onClick={() => { closeMoreMenu(true); studySet.open({ tab: 'file' }); }}
                    >
                      <Icon name="upload" size={20} />Import
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      className="dg-more-item"
                      onClick={() => { closeMoreMenu(true); studySet.open({ tab: 'export' }); }}
                    >
                      <Icon name="download" size={20} />Export study set
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      className="dg-more-item"
                      onClick={() => { closeMoreMenu(true); fileInputRef.current?.click(); }}
                    >
                      <Icon name="upload" size={20} />Import .drawio
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      className="dg-more-item"
                      onClick={() => { closeMoreMenu(true); exportDrawio(); }}
                    >
                      <Icon name="download" size={20} />Export .drawio
                    </button>
                  </div>
                )}
              </div>
              {signIn}
              <button type="button" className="dg-action" aria-label="Export PNG" disabled={diagram.shapes.length === 0} onClick={exportPng}>
                <Icon name="download" /><span className="dg-action-full">Export PNG</span><span className="dg-action-compact" aria-hidden="true">PNG</span>
              </button>
            </div>
          </>
        )}
      </header>

      {!phone && <Rail tool={tool} onTool={(t) => setConnect(t === 'connect')} onAdd={addKind} />}

      <div className="dg-stage">
        <div
          ref={canvasRef} className="dg-canvas" role="group" aria-label="Diagram canvas, arrow keys move the view, plus and minus zoom, 0 fits" tabIndex={0} onKeyDown={onCanvasKey} data-tool={tool} style={canvasVars}
          onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={endGesture} onPointerCancel={endGesture} onDoubleClick={onDoubleClick}
        >
          <DiagramWorld
            diagram={diagram} selection={selection} editing={editing} source={source} hover={hover} rubber={rubber}
            connecting={tool === 'connect'} onEditEnd={onEditEnd} inv={1 / view.zoom}
          />
        </div>

        {phone && tool === 'connect' && (
          <button type="button" className="dg-connect-chip" aria-label="Connect mode on. Tap to turn off" onClick={() => setConnect(false)}>
            <Icon name="connect" size={20} stroke={2.2} />Connect<Icon name="close" size={18} stroke={2.4} />
          </button>
        )}
        {!phone && (
          <button type="button" className="dg-btn dg-panel-toggle" aria-label={panel ? 'Close format panel' : 'Open format panel'} aria-expanded={panel} onClick={() => setPanel((o) => !o)}>
            <Icon name="panel" />
          </button>
        )}
        {pos && controls && (
          <div className="dg-format" role="toolbar" aria-label={selShape ? 'Format shape' : 'Format link'} style={{ left: pos.left, top: pos.top }}>
            <FormatControls c={controls} />
          </div>
        )}
        {phone && sheet === 'add' && (
          <Sheet label="Add a shape" items={(['box', 'rounded', 'circle', 'diamond', 'note', 'table'] as ShapeKind[]).map((k) => ({
            label: ({ box: 'Box', rounded: 'Rounded', circle: 'Circle', diamond: 'Decision', note: 'Note', table: 'Table' } as Record<string, string>)[k]!,
            icon: k, onClick: () => addKind(k),
          }))} />
        )}
        {phone && sheet === 'more' && (
          <Sheet label="More" items={[
            { label: 'Redo', icon: 'redo', onClick: () => { doRedo(); setSheet('none'); }, disabled: !canRedo(hist) },
            { label: 'Fit to screen', icon: 'fit', onClick: () => { fit(); setSheet('none'); } },
            { label: 'Templates', icon: 'template', onClick: openTemplateChooser },
            { label: 'Outline', icon: 'outline', onClick: () => { setPanel(true); setSheet('none'); } },
            { label: 'Import', icon: 'upload', onClick: () => openStudySet('file') },
            { label: 'Export study set', icon: 'download', onClick: () => openStudySet('export') },
            { label: 'Import .drawio', icon: 'upload', onClick: () => { fileInputRef.current?.click(); setSheet('none'); } },
            { label: 'Export .drawio', icon: 'download', onClick: () => { exportDrawio(); setSheet('none'); } },
            ...(action === 'sign-in' ? [{ label: 'Sign in to save', icon: 'arrow', onClick: () => undefined, href: SIGN_IN_HREF }] : []),
          ]} />
        )}
        {phone && sel && controls && (sheet === 'none' || sheet === 'colour') && !editing && (
          <Sheet
            label={selShape ? 'Shape actions' : 'Link actions'}
            items={sheet === 'colour' ? undefined : [
              { label: 'Color', icon: 'colour', onClick: () => setSheet('colour') },
              ...(selShape ? [
                { label: 'Duplicate', icon: 'duplicate', onClick: duplicate },
                { label: 'Delete', icon: 'delete', onClick: remove },
                { label: 'Bring forward', icon: 'forward', onClick: () => reorderSel(1) },
              ] : [{ label: 'Delete', icon: 'delete', onClick: remove }]),
            ]}
          >
            {sheet === 'colour' && <div className="dg-sheet-row"><FormatControls c={controls} /></div>}
          </Sheet>
        )}
        {panel && (
          <Panel
            diagram={diagram} selection={selection} controls={controls} text={panelText} actions={actions}
            onText={(v) => selShape && apply((d) => setShapeText(d, selShape.id, v), `text:${selShape.id}`)}
            onSelect={(s) => { select(s); if (s?.type === 'shape') focusAfter.current = s.id; }}
            onClose={() => setPanel(false)} onTemplates={openTemplateChooser}
          />
        )}
      </div>

      {phone && (
        <PhoneToolbar
          tool={tool} canUndo={canUndo(hist)} sheet={sheet}
          onAdd={() => setSheet((s) => (s === 'add' ? 'none' : 'add'))} onConnect={() => setConnect(tool !== 'connect')}
          onText={() => addKind('text')} onUndo={doUndo} onMore={() => setSheet((s) => (s === 'more' ? 'none' : 'more'))}
        />
      )}
      {!panel && <OutlineText diagram={diagram} />}
      <input
        ref={fileInputRef}
        type="file"
        accept=".drawio,.xml,application/xml,text/xml"
        className="dg-sr"
        tabIndex={-1}
        aria-label="Import .drawio file"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          void importDrawio(file);
        }}
      />
      <div className="dg-sr" role="status" aria-live="polite">{said}</div>
      </div>
      {chooser && (
        <TemplateChooser parent={parent} title={title} backHref={backHref} phone={phone} modal={chooserModal} onCancel={() => setChooser(false)} onUse={applyTemplate} />
      )}
      {studySet.node}
    </div>
  );
}
