/**
 * Export as a PNG. The diagram is drawn to a plain SVG string (shapes, text, links) and that is painted onto a canvas
 * at twice the size. Everything stays in the browser: no network call, no server. The pure parts (text wrapping, the
 * SVG, the file name) are unit tested; `downloadPng` is the thin browser part.
 */
import { shapeName, swatchOf, type Diagram, type Shape, type Swatch } from './diagram';
import { drawLink, bounds, LINK_WIDTH } from './diagramgeometry';

export const EXPORT_SCALE = 2;
export const EXPORT_MARGIN = 32;
/** Longest side of the exported picture in pixels, so a huge diagram cannot ask the browser for an unusable canvas. */
export const EXPORT_MAX_SIDE = 8192;

/** Every colour the picture uses, read from the page's tokens at export time (so Light and Dark both export correctly). */
export interface ExportColours {
  page: string; ink: string; soft: string; line: string;
  swatch: Record<Swatch, string>; charcoal: string; ivory: string;
}

const INK_ON_SWATCH: Record<Swatch, 'ivory' | 'charcoal'> = { walnut: 'ivory', bronze: 'ivory', sand: 'charcoal', ivory: 'charcoal', copper: 'charcoal', glow: 'charcoal' };
const EDGE_OF_SWATCH: Record<Swatch, Swatch> = { walnut: 'sand', bronze: 'sand', sand: 'sand', ivory: 'sand', copper: 'copper', glow: 'glow' };

export const esc = (value: string) =>
  value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');

/** Break text into lines no wider than `max`, by words, and by characters for a word that is too long on its own. */
export function wrapText(text: string, max: number, measure: (s: string) => number): string[] {
  const lines: string[] = [];
  for (const paragraph of text.split('\n')) {
    let line = '';
    for (const word of paragraph.split(/\s+/).filter(Boolean)) {
      const tryLine = line ? `${line} ${word}` : word;
      if (measure(tryLine) <= max) { line = tryLine; continue; }
      if (line) lines.push(line);
      line = '';
      let rest = word;
      while (measure(rest) > max && rest.length > 1) {
        let n = rest.length - 1;
        while (n > 1 && measure(rest.slice(0, n)) > max) n -= 1;
        lines.push(rest.slice(0, n));
        rest = rest.slice(n);
      }
      line = rest;
    }
    lines.push(line);
  }
  return lines.length ? lines : [''];
}

export interface Layout { x: number; y: number; w: number; h: number }
export function exportLayout(d: Diagram, measure?: (text: string, size: number, weight: number) => number): Layout {
  const b = bounds(d) ?? { x: 0, y: 0, w: 320, h: 200 };
  let left = b.x, top = b.y, right = b.x + b.w, bottom = b.y + b.h;

  // Text and sticky notes are intentionally visible outside their shape bounds in the editor.
  // Include their rendered line boxes so a PNG canvas never silently crops words still visible on screen.
  if (measure) for (const shape of d.shapes) {
    if (shape.kind !== 'text' && shape.kind !== 'note') continue;
    const size = shape.size ?? 16;
    const weight = shape.bold ? 700 : 400;
    const maxW = shape.kind === 'note' ? shape.w - 28 : shape.w;
    const lines = wrapText(shape.text, maxW, (text) => measure(text, size, weight));
    const lineHeight = Math.round(size * 1.5);
    const centerY = shape.y + shape.h / 2;
    const first = centerY - ((lines.length - 1) * lineHeight) / 2;
    const last = first + (lines.length - 1) * lineHeight;
    const lineBox = lineHeight / 2;
    left = Math.min(left, shape.x);
    right = Math.max(right, shape.x + shape.w);
    top = Math.min(top, first - lineBox);
    bottom = Math.max(bottom, last + lineBox);
  }

  return { x: left - EXPORT_MARGIN, y: top - EXPORT_MARGIN, w: right - left + EXPORT_MARGIN * 2, h: bottom - top + EXPORT_MARGIN * 2 };
}
export function exportScale(l: Layout): number {
  return Math.min(EXPORT_SCALE, EXPORT_MAX_SIDE / Math.max(l.w, l.h));
}

const FONT = 'Lato, system-ui, sans-serif';
const num = (n: number) => Math.round(n * 100) / 100;

function textBlock(lines: string[], cx: number, cy: number, size: number, fill: string, weight: number, anchor: 'middle' | 'start', lineHeight: number): string {
  const top = cy - ((lines.length - 1) * lineHeight) / 2;
  const tspans = lines.map((l, i) => `<tspan x="${num(cx)}" y="${num(top + i * lineHeight)}">${esc(l)}</tspan>`).join('');
  return `<text font-family="${FONT}" font-size="${size}" font-weight="${weight}" fill="${fill}" text-anchor="${anchor}" dominant-baseline="central">${tspans}</text>`;
}

function shapeSvg(s: Shape, c: ExportColours, measure: (text: string, size: number, weight: number) => number, shapeIndex: number): string {
  const sw = swatchOf(s) ?? 'walnut';
  const fill = c.swatch[sw];
  const edge = c.swatch[EDGE_OF_SWATCH[sw]];
  const ink = INK_ON_SWATCH[sw] === 'ivory' ? c.ivory : c.charcoal;
  const dash = s.dashed ? ' stroke-dasharray="7 6"' : '';
  const size = s.size ?? 16;
  const lineHeight = Math.round(size * 1.5);
  const label = (text: string, cx: number, cy: number, maxW: number, colour: string, anchor: 'middle' | 'start' = 'middle', weight = s.bold ? 700 : 400) =>
    textBlock(wrapText(text, maxW, (t) => measure(t, size, weight)), cx, cy, size, colour, weight, anchor, lineHeight);
  const clipLabel = (markup: string, geometry: string) => {
    const clipId = `dg-export-shape-${shapeIndex}`;
    return `<defs><clipPath id="${clipId}" clipPathUnits="userSpaceOnUse">${geometry}</clipPath></defs><g clip-path="url(#${clipId})">${markup}</g>`;
  };
  const x = s.x, y = s.y, w = s.w, h = s.h;
  switch (s.kind) {
    case 'text':
      return label(s.text, s.align === 'center' ? x + w / 2 : x, y + h / 2, w, s.soft ? c.soft : c.ink, s.align === 'center' ? 'middle' : 'start');
    case 'diamond': {
      const geometry = `<polygon points="${num(x + w / 2)},${num(y)} ${num(x + w)},${num(y + h / 2)} ${num(x + w / 2)},${num(y + h)} ${num(x)},${num(y + h / 2)}"/>`;
      return `<polygon points="${num(x + w / 2)},${num(y)} ${num(x + w)},${num(y + h / 2)} ${num(x + w / 2)},${num(y + h)} ${num(x)},${num(y + h / 2)}" fill="${fill}"/>`
        + clipLabel(label(s.text, x + w / 2, y + h / 2, w - 88, ink), geometry);
    }
    case 'circle': {
      const geometry = `<ellipse cx="${num(x + w / 2)}" cy="${num(y + h / 2)}" rx="${num(w / 2)}" ry="${num(h / 2)}"/>`;
      return `<ellipse cx="${num(x + w / 2)}" cy="${num(y + h / 2)}" rx="${num(w / 2)}" ry="${num(h / 2)}" fill="${fill}" stroke="${edge}" stroke-width="1.5"${dash}/>`
        + clipLabel(label(s.text, x + w / 2, y + h / 2, w - 28, ink), geometry);
    }
    case 'table': {
      const cols = s.cols ?? 3, rows = s.rows ?? 3, cw = w / cols, rh = h / rows;
      let out = `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="8" fill="none" stroke="${edge}" stroke-width="1.5"${dash}/>`
        + `<rect x="${x}" y="${y}" width="${w}" height="${num(rh)}" rx="8" fill="${fill}"/>`;
      for (let i = 1; i < rows; i++) out += `<line x1="${x}" y1="${num(y + i * rh)}" x2="${x + w}" y2="${num(y + i * rh)}" stroke="${edge}"/>`;
      for (let i = 1; i < cols; i++) out += `<line x1="${num(x + i * cw)}" y1="${y}" x2="${num(x + i * cw)}" y2="${y + h}" stroke="${edge}"/>`;
      (s.cells ?? []).forEach((text, i) => {
        if (!text) return;
        const col = i % cols, row = Math.floor(i / cols);
        const cellX = x + col * cw, cellY = y + row * rh;
        const clipId = `dg-export-table-${shapeIndex}-cell-${i}`;
        out += `<defs><clipPath id="${clipId}"><rect x="${num(cellX)}" y="${num(cellY)}" width="${num(cw)}" height="${num(rh)}"/></clipPath></defs>`
          + `<g clip-path="url(#${clipId})">${textBlock(wrapText(text, cw - 16, (t) => measure(t, 15, row === 0 ? 700 : 400)), cellX + cw / 2, cellY + rh / 2, 15, row === 0 ? ink : c.ink, row === 0 ? 700 : 400, 'middle', 22)}</g>`;
      });
      return out;
    }
    default: {
      const rx = s.kind === 'box' || s.kind === 'note' ? 4 : s.kind === 'terminal' ? h / 2 : 14;
      const geometry = `<rect x="${num(x)}" y="${num(y)}" width="${num(w)}" height="${num(h)}" rx="${num(rx)}"/>`;
      const text = s.kind === 'note'
        ? label(s.text, x + 14, y + h / 2, w - 28, ink, 'start')
        : label(s.text, x + w / 2, y + h / 2, w - 28, ink);
      return `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${num(rx)}" fill="${fill}" stroke="${edge}" stroke-width="1.5"${dash}/>`
        + (s.kind === 'note' ? text : clipLabel(text, geometry));
    }
  }
}

/** The whole picture as an SVG document. `fontCss` (optional) embeds the page's font so the picture does not fall back. */
export function diagramSvg(d: Diagram, colours: ExportColours, measure: (text: string, size: number, weight: number) => number, fontCss = ''): { svg: string; layout: Layout } {
  const layout = exportLayout(d, measure);
  const byId = new Map(d.shapes.map((s) => [s.id, s]));
  const links = d.links.map((l) => {
    const a = byId.get(l.from), b = byId.get(l.to);
    if (!a || !b) return '';
    const drawn = drawLink(a, b, l, LINK_WIDTH);
    const colour = l.swatch ? colours.swatch[l.swatch] : colours.soft;
    const dash = l.dashed ? ' stroke-dasharray="7 6"' : '';
    const head = drawn.head ? `<path d="${drawn.head}" ${drawn.headFilled ? `fill="${colour}"` : `fill="none" stroke="${colour}" stroke-width="${LINK_WIDTH}" stroke-linecap="round" stroke-linejoin="round"`}/>` : '';
    return `<path d="${drawn.d}" fill="none" stroke="${colour}" stroke-width="${LINK_WIDTH}" stroke-linecap="round" stroke-linejoin="round"${dash}/>${head}`;
  }).join('');
  const shapes = d.shapes.map((s, index) => `<g><title>${esc(shapeName(s))}</title>${shapeSvg(s, colours, measure, index)}</g>`).join('');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${num(layout.w)}" height="${num(layout.h)}" viewBox="${num(layout.x)} ${num(layout.y)} ${num(layout.w)} ${num(layout.h)}">`
    + (fontCss ? `<style>${fontCss}</style>` : '')
    + `<rect x="${num(layout.x)}" y="${num(layout.y)}" width="${num(layout.w)}" height="${num(layout.h)}" fill="${colours.page}"/>${links}${shapes}</svg>`;
  return { svg, layout };
}

/** A safe file name from a title: lowercase words joined by dashes, or "organizer-diagram". */
export function exportFileName(title: string): string {
  const slug = title.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);
  return `${slug || 'organizer-diagram'}.png`;
}
