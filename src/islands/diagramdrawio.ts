import {
  LIMITS,
  type ArrowEnd,
  type Diagram,
  type Link,
  type Shape,
  type ShapeKind,
  type Swatch,
} from './diagram';

const MAX_XML_BYTES = 2 * 1024 * 1024;

const SWATCH_HEX: Record<Swatch, { fill: string; stroke: string }> = {
  walnut: { fill: '#f5efe6', stroke: '#5c4033' },
  bronze: { fill: '#f3e7d3', stroke: '#8c6239' },
  sand: { fill: '#f7f3eb', stroke: '#9e8f77' },
  ivory: { fill: '#fdfbf7', stroke: '#6b5e4f' },
  copper: { fill: '#f6e4d8', stroke: '#a85a32' },
  glow: { fill: '#faeee5', stroke: '#c47448' },
};

const HEX_TO_SWATCH = new Map<string, Swatch>(
  Object.entries(SWATCH_HEX).flatMap(([sw, { fill, stroke }]) => [
    [fill.toLowerCase(), sw as Swatch],
    [stroke.toLowerCase(), sw as Swatch],
  ]),
);

function escapeXml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function shapeStyle(shape: Shape): string {
  const parts: string[] = [];
  switch (shape.kind) {
    case 'box':
      parts.push('rounded=0', 'whiteSpace=wrap', 'html=0');
      break;
    case 'rounded':
      parts.push('rounded=1', 'whiteSpace=wrap', 'html=0');
      break;
    case 'terminal':
      parts.push('rounded=1', 'arcSize=50', 'whiteSpace=wrap', 'html=0');
      break;
    case 'circle':
      parts.push('ellipse', 'whiteSpace=wrap', 'html=0');
      break;
    case 'diamond':
      parts.push('rhombus', 'whiteSpace=wrap', 'html=0');
      break;
    case 'note':
      parts.push('shape=note', 'whiteSpace=wrap', 'html=0');
      break;
    case 'text':
      parts.push('text', 'strokeColor=none', 'fillColor=none', 'whiteSpace=wrap', 'html=0');
      break;
    case 'table':
      parts.push('shape=table', 'whiteSpace=wrap', 'html=0');
      break;
  }
  if (shape.swatch && shape.kind !== 'text') {
    const hex = SWATCH_HEX[shape.swatch];
    parts.push(`fillColor=${hex.fill}`, `strokeColor=${hex.stroke}`, `cueorySwatch=${shape.swatch}`);
  }
  if (shape.dashed) parts.push('dashed=1');
  if (shape.bold) parts.push('fontStyle=1');
  if (shape.size) parts.push(`fontSize=${shape.size}`);
  if (shape.align === 'center') parts.push('align=center');
  return `${parts.join(';')};`;
}

function linkStyle(link: Link): string {
  const parts: string[] = [
    link.route === 'straight' ? 'edgeStyle=none' : 'edgeStyle=orthogonalEdgeStyle',
    'rounded=1',
    'html=0',
  ];
  if (link.head === 'none') {
    parts.push('endArrow=none');
  } else if (link.head === 'open') {
    parts.push('endArrow=open', 'endFill=0');
  } else {
    parts.push('endArrow=block', 'endFill=1');
  }
  if (link.dashed) parts.push('dashed=1');
  if (link.swatch) {
    const hex = SWATCH_HEX[link.swatch];
    parts.push(`strokeColor=${hex.stroke}`, `cueorySwatch=${link.swatch}`);
  }
  return `${parts.join(';')};`;
}

/** Serializes a Cueory Diagram to an uncompressed .drawio XML string. */
export function toDrawioXml(diagram: Diagram): string {
  const lines: string[] = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<mxfile host="cueory.app" type="device">',
    '  <diagram id="cueory-diagram" name="Organizer">',
    '    <mxGraphModel dx="800" dy="600" grid="1" gridSize="16" guides="1" tooltips="1" connect="1" arrows="1" fold="1" page="1" pageScale="1" pageWidth="850" pageHeight="1100">',
    '      <root>',
    '        <mxCell id="0" />',
    '        <mxCell id="1" parent="0" />',
  ];

  for (const s of diagram.shapes) {
    const label = s.kind === 'table' ? (s.cells ?? []).filter(Boolean).join(' | ') : s.text;
    const styleAttr = ['style', `"${escapeXml(shapeStyle(s))}"`].join('=');
    lines.push(
      `        <mxCell id="${escapeXml(s.id)}" value="${escapeXml(label)}" ${styleAttr} vertex="1" parent="1">`,
    );
    lines.push(
      `          <mxGeometry x="${Math.round(s.x)}" y="${Math.round(s.y)}" width="${Math.round(s.w)}" height="${Math.round(s.h)}" as="geometry" />`,
    );
    lines.push('        </mxCell>');
  }

  for (const l of diagram.links) {
    const styleAttr = ['style', `"${escapeXml(linkStyle(l))}"`].join('=');
    lines.push(
      `        <mxCell id="${escapeXml(l.id)}" value="" ${styleAttr} edge="1" parent="1" source="${escapeXml(l.from)}" target="${escapeXml(l.to)}">`,
    );
    lines.push('          <mxGeometry relative="1" as="geometry" />');
    lines.push('        </mxCell>');
  }

  lines.push('      </root>', '    </mxGraphModel>', '  </diagram>', '</mxfile>');
  return lines.join('\n');
}

function parseStyleMap(style: string): Map<string, string> {
  const map = new Map<string, string>();
  for (const token of style.split(';')) {
    const trimmed = token.trim();
    if (!trimmed) continue;
    const eq = trimmed.indexOf('=');
    if (eq === -1) map.set(trimmed, '1');
    else map.set(trimmed.slice(0, eq).trim(), trimmed.slice(eq + 1).trim());
  }
  return map;
}

function inferKind(style: Map<string, string>): ShapeKind {
  if (style.has('ellipse')) return 'circle';
  if (style.has('rhombus')) return 'diamond';
  if (style.get('shape') === 'note') return 'note';
  if (style.get('shape') === 'table') return 'table';
  if (style.has('text')) return 'text';
  if (style.get('rounded') === '1') {
    return style.get('arcSize') === '50' ? 'terminal' : 'rounded';
  }
  return 'box';
}

function inferSwatch(style: Map<string, string>): Swatch | undefined {
  const explicit = style.get('cueorySwatch') as Swatch | undefined;
  if (explicit && explicit in SWATCH_HEX) return explicit;
  const fill = style.get('fillColor')?.toLowerCase();
  if (fill && HEX_TO_SWATCH.has(fill)) return HEX_TO_SWATCH.get(fill);
  const stroke = style.get('strokeColor')?.toLowerCase();
  if (stroke && HEX_TO_SWATCH.has(stroke)) return HEX_TO_SWATCH.get(stroke);
  return undefined;
}

function inferArrow(style: Map<string, string>): ArrowEnd {
  const endArrow = style.get('endArrow');
  if (endArrow === 'none') return 'none';
  if (endArrow === 'open' || style.get('endFill') === '0') return 'open';
  return 'filled';
}

function cleanLabel(raw: string, isHtml: boolean): string {
  const text = isHtml
    ? raw.replace(/<[^>]*>/g, ' ').replace(/&nbsp;/gi, ' ')
    : raw;
  return text.replace(/\s+/g, ' ').trim().slice(0, LIMITS.text);
}

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

function unescapeXml(text: string): string {
  return text
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

function parseAttrs(raw: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  for (const m of raw.matchAll(/([A-Za-z_:][\w:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) {
    attrs[m[1]!] = unescapeXml(m[2] ?? m[3] ?? '');
  }
  return attrs;
}

interface ParsedCell {
  attrs: Record<string, string>;
  geo?: Record<string, string>;
}

function extractCellsFromXml(xmlText: string): { hasModel: boolean; hasCompressedDiagram: boolean; cells: ParsedCell[] } | { error: string } {
  if (typeof DOMParser !== 'undefined') {
    const doc = new DOMParser().parseFromString(xmlText, 'text/xml');
    if (doc.querySelector('parsererror')) {
      return { error: 'Could not read that .drawio file: invalid XML.' };
    }
    const diagramEl = doc.querySelector('diagram');
    const modelEl = doc.querySelector('mxGraphModel');
    if (!modelEl) {
      return {
        hasModel: false,
        hasCompressedDiagram: Boolean(diagramEl && diagramEl.textContent && diagramEl.textContent.trim().length > 0),
        cells: [],
      };
    }
    const cells = [...modelEl.querySelectorAll('root > mxCell')].map((cell) => {
      const attrs: Record<string, string> = {};
      for (const a of cell.attributes) attrs[a.name] = a.value;
      const geoEl = cell.querySelector('mxGeometry');
      let geo: Record<string, string> | undefined;
      if (geoEl) {
        geo = {};
        for (const a of geoEl.attributes) geo[a.name] = a.value;
      }
      return { attrs, geo };
    });
    return { hasModel: true, hasCompressedDiagram: false, cells };
  }

  // Fallback for Node unit tests without DOMParser: validate basic tag balance and extract mxCell/mxGeometry.
  if (!/<mxfile[\s>]/i.test(xmlText) && !/<mxGraphModel[\s>]/i.test(xmlText)) {
    return { error: 'Could not read that .drawio file: invalid XML.' };
  }
  const hasModel = /<mxGraphModel[\s>]/i.test(xmlText);
  if (!hasModel) {
    const diagMatch = /<diagram[^>]*>([\s\S]*?)<\/diagram>/i.exec(xmlText);
    return {
      hasModel: false,
      hasCompressedDiagram: Boolean(diagMatch && diagMatch[1]!.trim().length > 0),
      cells: [],
    };
  }
  const cells: ParsedCell[] = [];
  const cellRe = /<mxCell\b([^>]*?)(?:\/>|>([\s\S]*?)<\/mxCell>)/gi;
  for (const m of xmlText.matchAll(cellRe)) {
    const attrs = parseAttrs(m[1] ?? '');
    const inner = m[2] ?? '';
    const geoMatch = /<mxGeometry\b([^>]*?)(?:\/>|>)/i.exec(inner);
    const geo = geoMatch ? parseAttrs(geoMatch[1] ?? '') : undefined;
    cells.push({ attrs, geo });
  }
  return { hasModel: true, hasCompressedDiagram: false, cells };
}

/** Parses an uncompressed .drawio XML string into a Cueory Diagram. */
export function parseDrawioXml(xmlText: string): { diagram: Diagram } | { error: string } {
  if (!xmlText || !xmlText.trim()) return { error: 'That file is empty.' };
  if (xmlText.length > MAX_XML_BYTES) return { error: 'That .drawio file is too large (max 2 MB).' };

  const extracted = extractCellsFromXml(xmlText);
  if ('error' in extracted) return extracted;
  if (!extracted.hasModel) {
    if (extracted.hasCompressedDiagram) {
      return {
        error: 'Compressed .drawio files are not supported. In draw.io, uncheck Compressed in File > Properties and save again.',
      };
    }
    return { error: 'Could not find a diagram in that .drawio file.' };
  }

  const shapes: Shape[] = [];
  const idMap = new Map<string, string>();

  for (const { attrs, geo } of extracted.cells) {
    if (attrs.vertex !== '1') continue;
    if (shapes.length >= LIMITS.shapes) break;

    const origId = attrs.id ?? '';
    const newId = `s${shapes.length + 1}`;
    if (origId) idMap.set(origId, newId);

    const style = parseStyleMap(attrs.style ?? '');
    const kind = inferKind(style);
    const rawX = Number.parseFloat(geo?.x ?? '0');
    const rawY = Number.parseFloat(geo?.y ?? '0');
    const rawW = Number.parseFloat(geo?.width ?? '176');
    const rawH = Number.parseFloat(geo?.height ?? '64');

    const x = Number.isFinite(rawX) ? clamp(Math.round(rawX), -LIMITS.coord, LIMITS.coord) : 0;
    const y = Number.isFinite(rawY) ? clamp(Math.round(rawY), -LIMITS.coord, LIMITS.coord) : 0;
    const w = Number.isFinite(rawW) ? clamp(Math.round(rawW), LIMITS.minW, LIMITS.maxSize) : 176;
    const h = Number.isFinite(rawH) ? clamp(Math.round(rawH), LIMITS.minH, LIMITS.maxSize) : 64;

    const text = cleanLabel(attrs.value ?? '', style.get('html') === '1');
    const swatch = inferSwatch(style);
    const dashed = style.get('dashed') === '1' ? true : undefined;
    const bold = style.get('fontStyle') === '1' ? true : undefined;
    const align = style.get('align') === 'center' ? 'center' : undefined;

    const shape: Shape = { id: newId, kind, x, y, w, h, text };
    if (swatch) shape.swatch = swatch;
    if (dashed) shape.dashed = true;
    if (bold) shape.bold = true;
    if (align) shape.align = 'center';
    if (kind === 'table') {
      shape.cols = 3;
      shape.rows = 3;
      shape.cells = Array.from({ length: 9 }, (_, i) => (i === 0 ? text : ''));
    }
    shapes.push(shape);
  }

  const links: Link[] = [];
  for (const { attrs } of extracted.cells) {
    if (attrs.edge !== '1') continue;
    if (links.length >= LIMITS.links) break;

    const from = idMap.get(attrs.source ?? '');
    const to = idMap.get(attrs.target ?? '');
    if (!from || !to) continue;

    const style = parseStyleMap(attrs.style ?? '');
    const link: Link = {
      id: `l${links.length + 1}`,
      from,
      to,
      head: inferArrow(style),
      route: style.get('edgeStyle') === 'none' ? 'straight' : 'auto',
    };
    if (style.get('dashed') === '1') link.dashed = true;
    const swatch = inferSwatch(style);
    if (swatch) link.swatch = swatch;
    links.push(link);
  }

  return { diagram: { shapes, links } };
}
