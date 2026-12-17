/**
 * The organizer's diagram model (mini diagram tool). Plain data and pure functions only: no DOM, no storage, no
 * network. Every function returns a new diagram and leaves its input alone, so history (diagramhistory.ts) can keep
 * earlier copies. Nothing here is saved anywhere: a diagram lives in the open page (Christian's rule: nothing a
 * student makes persists without an account).
 */
export type ShapeKind = 'box' | 'rounded' | 'terminal' | 'circle' | 'diamond' | 'note' | 'text' | 'table';
/** The five brand swatches in the format bar, plus the sticky note's own Copper Glow. */
export type Swatch = 'walnut' | 'bronze' | 'sand' | 'ivory' | 'copper' | 'glow';
export type ArrowEnd = 'filled' | 'open' | 'none';

export interface Shape {
  id: string;
  kind: ShapeKind;
  x: number;
  y: number;
  w: number;
  h: number;
  text: string;
  swatch?: Swatch;
  dashed?: boolean;
  /** Text shapes only: font size in px (the rendering uses 14 for small labels and 28 for a title). */
  size?: number;
  bold?: boolean;
  /** Text shapes only: the quieter Sand text of a small label. */
  soft?: boolean;
  /** Text shapes only: centred in its box instead of starting at the left. */
  align?: 'center';
  /** Tables only: row-major cell text, `cols` columns by `rows` rows. */
  cols?: number;
  rows?: number;
  cells?: string[];
}

export interface Link {
  id: string;
  from: string;
  to: string;
  dashed?: boolean;
  head: ArrowEnd;
  swatch?: Swatch;
  /** 'auto' draws a straight line when the shapes line up and a single elbow otherwise; 'straight' is always direct. */
  route?: 'auto' | 'straight';
}

export interface Diagram {
  shapes: Shape[];
  links: Link[];
}

export type Selection = { type: 'shape'; id: string } | { type: 'link'; id: string } | null;

export const PICKER_SWATCHES: readonly Swatch[] = ['walnut', 'bronze', 'sand', 'ivory', 'copper'];
export const SWATCH_NAMES: Record<Swatch, string> = {
  walnut: 'Walnut', bronze: 'Bronze', sand: 'Sand', ivory: 'Ivory', copper: 'Copper', glow: 'Copper Glow',
};
export const KIND_NAMES: Record<ShapeKind, string> = {
  box: 'Box', rounded: 'Rounded box', terminal: 'Start or end', circle: 'Circle', diamond: 'Diamond for decisions',
  note: 'Sticky note', text: 'Text', table: 'Table',
};
/** The shapes on the rail, in order. `terminal` is reached from templates only. */
export const RAIL_KINDS: readonly ShapeKind[] = ['box', 'rounded', 'circle', 'diamond', 'note', 'text', 'table'];

export const KIND_DEFAULTS: Record<ShapeKind, { w: number; h: number; swatch: Swatch | undefined; text: string }> = {
  box: { w: 176, h: 64, swatch: 'walnut', text: '' },
  rounded: { w: 176, h: 64, swatch: 'walnut', text: '' },
  terminal: { w: 176, h: 64, swatch: 'copper', text: '' },
  circle: { w: 96, h: 96, swatch: 'walnut', text: '' },
  diamond: { w: 200, h: 136, swatch: 'bronze', text: '' },
  note: { w: 176, h: 92, swatch: 'glow', text: '' },
  text: { w: 160, h: 32, swatch: undefined, text: 'Text' },
  table: { w: 240, h: 128, swatch: 'walnut', text: '' },
};

export const LIMITS = { shapes: 200, links: 400, text: 200, coord: 20000, minW: 24, minH: 16, maxSize: 2000 } as const;
export const MIN_SIZE: Record<ShapeKind, { w: number; h: number }> = {
  box: { w: 64, h: 40 }, rounded: { w: 64, h: 40 }, terminal: { w: 64, h: 40 }, circle: { w: 48, h: 48 },
  diamond: { w: 96, h: 64 }, note: { w: 64, h: 48 }, text: { w: 24, h: 16 }, table: { w: 96, h: 64 },
};

export const emptyDiagram = (): Diagram => ({ shapes: [], links: [] });
export const swatchOf = (shape: Shape): Swatch | undefined => shape.swatch ?? KIND_DEFAULTS[shape.kind].swatch;
export const shapeById = (d: Diagram, id: string): Shape | undefined => d.shapes.find((s) => s.id === id);
export const linkById = (d: Diagram, id: string): Link | undefined => d.links.find((l) => l.id === id);

/** A short name a screen reader can say: the text, or the kind of shape when it has none. */
export function shapeName(shape: Shape): string {
  const text = shape.kind === 'table' ? (shape.cells ?? []).find((c) => c.trim()) ?? '' : shape.text;
  return text.trim() || KIND_NAMES[shape.kind];
}

export function nextId(d: Diagram, prefix: 's' | 'l'): string {
  const used = new Set<string>([...d.shapes.map((s) => s.id), ...d.links.map((l) => l.id)]);
  let n = (prefix === 's' ? d.shapes : d.links).length + 1;
  while (used.has(`${prefix}${n}`)) n += 1;
  return `${prefix}${n}`;
}

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
const cleanText = (value: string) => value.slice(0, LIMITS.text);

/** Boxes on a phone are a little smaller (160 by 52), as in the approved phone renderings. */
const COMPACT: Partial<Record<ShapeKind, { w: number; h: number }>> = { box: { w: 160, h: 52 }, rounded: { w: 160, h: 52 }, terminal: { w: 160, h: 52 } };

export function makeShape(d: Diagram, kind: ShapeKind, at: { x: number; y: number }, compact = false): Shape {
  const base = { ...KIND_DEFAULTS[kind], ...(compact ? COMPACT[kind] : {}) };
  const shape: Shape = {
    id: nextId(d, 's'), kind, x: Math.round(at.x - base.w / 2), y: Math.round(at.y - base.h / 2),
    w: base.w, h: base.h, text: base.text,
  };
  if (kind === 'table') {
    shape.cols = 3; shape.rows = 3; shape.cells = Array.from({ length: 9 }, () => '');
  }
  return shape;
}

export function addShape(d: Diagram, shape: Shape): Diagram {
  if (d.shapes.length >= LIMITS.shapes) return d;
  return { ...d, shapes: [...d.shapes, shape] };
}

function mapShape(d: Diagram, id: string, change: (s: Shape) => Shape): Diagram {
  if (!shapeById(d, id)) return d;
  return { ...d, shapes: d.shapes.map((s) => (s.id === id ? change(s) : s)) };
}

export const moveShape = (d: Diagram, id: string, dx: number, dy: number): Diagram =>
  mapShape(d, id, (s) => ({
    ...s, x: clamp(s.x + dx, -LIMITS.coord, LIMITS.coord), y: clamp(s.y + dy, -LIMITS.coord, LIMITS.coord),
  }));

export function setShapeText(d: Diagram, id: string, text: string, cell?: number): Diagram {
  return mapShape(d, id, (s) => {
    if (s.kind === 'table') {
      const cells = [...(s.cells ?? [])];
      if (cell === undefined || cell < 0 || cell >= cells.length) return s;
      cells[cell] = cleanText(text);
      return { ...s, cells };
    }
    return { ...s, text: cleanText(text) };
  });
}

export type Handle = 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w' | 'nw';
export const HANDLES: readonly Handle[] = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];

/** Drag one handle by (dx, dy) from the shape as it was: the opposite edge stays put and the size never goes below the minimum. */
export function resizeShape(d: Diagram, id: string, from: Shape, handle: Handle, dx: number, dy: number): Diagram {
  const min = MIN_SIZE[from.kind];
  let { x, y, w, h } = from;
  if (handle.includes('e')) w = clamp(from.w + dx, min.w, LIMITS.maxSize);
  if (handle.includes('s')) h = clamp(from.h + dy, min.h, LIMITS.maxSize);
  if (handle.includes('w')) { w = clamp(from.w - dx, min.w, LIMITS.maxSize); x = from.x + from.w - w; }
  if (handle.includes('n')) { h = clamp(from.h - dy, min.h, LIMITS.maxSize); y = from.y + from.h - h; }
  return mapShape(d, id, (s) => ({ ...s, x, y, w, h }));
}

/** Keyboard resize: grow or shrink from the bottom right corner. */
export const resizeBy = (d: Diagram, id: string, dw: number, dh: number): Diagram => {
  const s = shapeById(d, id);
  return s ? resizeShape(d, id, s, 'se', dw, dh) : d;
};

export function setSwatch(d: Diagram, sel: Selection, swatch: Swatch): Diagram {
  if (!sel) return d;
  if (sel.type === 'shape') return mapShape(d, sel.id, (s) => ({ ...s, swatch }));
  return { ...d, links: d.links.map((l) => (l.id === sel.id ? { ...l, swatch } : l)) };
}

export function toggleDashed(d: Diagram, sel: Selection): Diagram {
  if (!sel) return d;
  if (sel.type === 'shape') return mapShape(d, sel.id, (s) => ({ ...s, dashed: !s.dashed }));
  return { ...d, links: d.links.map((l) => (l.id === sel.id ? { ...l, dashed: !l.dashed } : l)) };
}

export const nextHead = (head: ArrowEnd): ArrowEnd => (head === 'filled' ? 'open' : head === 'open' ? 'none' : 'filled');

/** A link: cycles its own arrow end. A shape: cycles the arrow end of every link that leaves it. */
export function cycleHead(d: Diagram, sel: Selection): Diagram {
  if (!sel) return d;
  if (sel.type === 'link') return { ...d, links: d.links.map((l) => (l.id === sel.id ? { ...l, head: nextHead(l.head) } : l)) };
  const out = d.links.filter((l) => l.from === sel.id);
  if (out.length === 0) return d;
  const head = nextHead(out[0]!.head);
  return { ...d, links: d.links.map((l) => (l.from === sel.id ? { ...l, head } : l)) };
}

export function currentHead(d: Diagram, sel: Selection): ArrowEnd {
  if (!sel) return 'filled';
  if (sel.type === 'link') return linkById(d, sel.id)?.head ?? 'filled';
  return d.links.find((l) => l.from === sel.id)?.head ?? 'filled';
}
export function currentDashed(d: Diagram, sel: Selection): boolean {
  if (!sel) return false;
  return sel.type === 'link' ? !!linkById(d, sel.id)?.dashed : !!shapeById(d, sel.id)?.dashed;
}

export function removeSelection(d: Diagram, sel: Selection): Diagram {
  if (!sel) return d;
  if (sel.type === 'link') return { ...d, links: d.links.filter((l) => l.id !== sel.id) };
  return { shapes: d.shapes.filter((s) => s.id !== sel.id), links: d.links.filter((l) => l.from !== sel.id && l.to !== sel.id) };
}

export const DUPLICATE_OFFSET = 24;
export function duplicateShape(d: Diagram, id: string): { diagram: Diagram; id: string } | null {
  const s = shapeById(d, id);
  if (!s || d.shapes.length >= LIMITS.shapes) return null;
  const copy: Shape = { ...s, id: nextId(d, 's'), x: s.x + DUPLICATE_OFFSET, y: s.y + DUPLICATE_OFFSET, ...(s.cells ? { cells: [...s.cells] } : {}) };
  return { diagram: addShape(d, copy), id: copy.id };
}

/** Moves a shape one step up or down the stack (later shapes draw on top). */
export function reorder(d: Diagram, id: string, step: 1 | -1): Diagram {
  const i = d.shapes.findIndex((s) => s.id === id);
  const j = i + step;
  if (i < 0 || j < 0 || j >= d.shapes.length) return d;
  const shapes = [...d.shapes];
  [shapes[i], shapes[j]] = [shapes[j]!, shapes[i]!];
  return { ...d, shapes };
}

/** Adds an arrow from one shape to another. A shape cannot link to itself and the same pair is not linked twice. */
export function addLink(d: Diagram, from: string, to: string): { diagram: Diagram; id: string } | null {
  if (from === to || !shapeById(d, from) || !shapeById(d, to)) return null;
  if (d.links.some((l) => l.from === from && l.to === to) || d.links.length >= LIMITS.links) return null;
  const link: Link = { id: nextId(d, 'l'), from, to, head: 'filled' };
  return { diagram: { ...d, links: [...d.links, link] }, id: link.id };
}

export const linkName = (d: Diagram, link: Link): string => {
  const a = shapeById(d, link.from);
  const b = shapeById(d, link.to);
  return `From ${a ? shapeName(a) : 'a shape'} to ${b ? shapeName(b) : 'a shape'}`;
};

/** One line per shape and per link, for the outline panel and for screen readers. */
export function outline(d: Diagram): { shapes: { id: string; label: string }[]; links: { id: string; label: string }[] } {
  return {
    shapes: d.shapes.map((s) => ({ id: s.id, label: `${KIND_NAMES[s.kind]}: ${shapeName(s)}` })),
    links: d.links.map((l) => ({ id: l.id, label: linkName(d, l) })),
  };
}

const record = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const num = (v: unknown, lo: number, hi: number): number | null =>
  typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi ? v : null;
const KINDS = new Set<string>(Object.keys(KIND_DEFAULTS));
const SWATCHES = new Set<string>(Object.keys(SWATCH_NAMES));
const HEADS = new Set<string>(['filled', 'open', 'none']);

/** Reads a diagram from untrusted data (a template, a sample file). Anything invalid is dropped, never repaired by guessing. */
export function parseDiagram(data: unknown): Diagram {
  const out = emptyDiagram();
  if (!record(data)) return out;
  const ids = new Set<string>();
  for (const raw of Array.isArray(data.shapes) ? data.shapes.slice(0, LIMITS.shapes) : []) {
    if (!record(raw) || typeof raw.id !== 'string' || !raw.id || raw.id.length > 64 || ids.has(raw.id)) continue;
    if (typeof raw.kind !== 'string' || !KINDS.has(raw.kind)) continue;
    const x = num(raw.x, -LIMITS.coord, LIMITS.coord), y = num(raw.y, -LIMITS.coord, LIMITS.coord);
    const w = num(raw.w, LIMITS.minW, LIMITS.maxSize), h = num(raw.h, LIMITS.minH, LIMITS.maxSize);
    if (x === null || y === null || w === null || h === null) continue;
    const kind = raw.kind as ShapeKind;
    const shape: Shape = { id: raw.id, kind, x, y, w, h, text: typeof raw.text === 'string' ? cleanText(raw.text) : '' };
    if (typeof raw.swatch === 'string' && SWATCHES.has(raw.swatch)) shape.swatch = raw.swatch as Swatch;
    if (raw.dashed === true) shape.dashed = true;
    if (raw.bold === true) shape.bold = true;
    if (raw.soft === true) shape.soft = true;
    if (raw.align === 'center') shape.align = 'center';
    const size = num(raw.size, 8, 96);
    if (size !== null) shape.size = size;
    if (kind === 'table') {
      const cols = num(raw.cols, 1, 8) ?? 3, rows = num(raw.rows, 1, 12) ?? 3;
      const cells = Array.isArray(raw.cells) ? raw.cells : [];
      shape.cols = Math.floor(cols); shape.rows = Math.floor(rows);
      shape.cells = Array.from({ length: shape.cols * shape.rows }, (_, i) => (typeof cells[i] === 'string' ? cleanText(cells[i] as string) : ''));
    }
    ids.add(shape.id);
    out.shapes.push(shape);
  }
  const linkIds = new Set<string>();
  for (const raw of Array.isArray(data.links) ? data.links.slice(0, LIMITS.links) : []) {
    if (!record(raw) || typeof raw.id !== 'string' || !raw.id || linkIds.has(raw.id) || ids.has(raw.id)) continue;
    if (typeof raw.from !== 'string' || typeof raw.to !== 'string' || raw.from === raw.to || !ids.has(raw.from) || !ids.has(raw.to)) continue;
    const link: Link = { id: raw.id, from: raw.from, to: raw.to, head: HEADS.has(String(raw.head)) ? (raw.head as ArrowEnd) : 'filled' };
    if (raw.dashed === true) link.dashed = true;
    if (typeof raw.swatch === 'string' && SWATCHES.has(raw.swatch)) link.swatch = raw.swatch as Swatch;
    if (raw.route === 'straight') link.route = 'straight';
    linkIds.add(link.id);
    out.links.push(link);
  }
  return out;
}
