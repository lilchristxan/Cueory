/**
 * The drawing tools bar's icons, copied from the approved render (24 x 24, stroked; the size and stroke come from
 * board-tools.css). Each is decorative: the button that holds it carries the name.
 */
import type { ReactNode } from 'react';
import type { ShapeKind, LineStyle } from '../lib/math-board/shapes';

const Glyph = ({ children, className }: { children: ReactNode; className?: string }) => (
  <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false" className={className}>{children}</svg>
);

export type BarIcon = 'pen' | 'hi' | 'shapes' | 'select' | 'eraser' | 'duplicate' | 'delete' | 'close' | 'move' | 'bigger' | 'smaller';

export function BarGlyph({ name }: { name: BarIcon }) {
  switch (name) {
    case 'pen': return <Glyph><path d="M21.17 6.81a1 1 0 0 0-3.99-3.99L3.84 16.17a2 2 0 0 0-.5.83l-1.32 4.35a.5.5 0 0 0 .62.62l4.35-1.32a2 2 0 0 0 .83-.5z" /><path d="m15 5 4 4" /></Glyph>;
    case 'hi': return <Glyph><path d="m9 11-6 6v3h9l3-3" /><path d="m22 12-4.6 4.6a2 2 0 0 1-2.8 0l-5.2-5.2a2 2 0 0 1 0-2.8L14 4" /></Glyph>;
    case 'shapes': return <Glyph><path d="M12 2.8 16.4 10H7.6z" /><rect x="3" y="14" width="7" height="7" rx="1" /><circle cx="17.5" cy="17.5" r="3.5" /></Glyph>;
    case 'select': return <Glyph><rect x="3.5" y="3.5" width="17" height="17" rx="2" strokeDasharray="3 3" /></Glyph>;
    case 'eraser': return <Glyph><path d="m7 21-4.3-4.3c-1-1-1-2.5 0-3.4l9.6-9.6c1-1 2.5-1 3.4 0l5.6 5.6c1 1 1 2.5 0 3.4L13 21" /><path d="M22 21H7" /><path d="m5 11 9 9" /></Glyph>;
    case 'duplicate': return <Glyph><rect x="8" y="8" width="13" height="13" rx="2" /><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2" /></Glyph>;
    case 'delete': return <Glyph><path d="M3 6h18" /><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6" /><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2" /></Glyph>;
    case 'move': return <Glyph><path d="M12 3v18M3 12h18" /><path d="m9 6 3-3 3 3M9 18l3 3 3-3M6 9l-3 3 3 3M18 9l3 3-3 3" /></Glyph>;
    case 'bigger': return <Glyph><path d="M12 5v14M5 12h14" /></Glyph>;
    case 'smaller': return <Glyph><path d="M5 12h14" /></Glyph>;
    case 'close': return <Glyph><path d="M6 6l12 12M18 6L6 18" /></Glyph>;
  }
}

export function ShapeGlyph({ kind }: { kind: ShapeKind }) {
  switch (kind) {
    case 'line': return <Glyph><path d="M5 19 19 5" /></Glyph>;
    case 'arrow': return <Glyph><path d="M5 19 19 5" /><path d="M10 5h9v9" /></Glyph>;
    case 'rectangle': return <Glyph><rect x="4" y="5" width="16" height="14" rx="2" /></Glyph>;
    case 'circle': return <Glyph><circle cx="12" cy="12" r="8" /></Glyph>;
    case 'triangle': return <Glyph><path d="M12 4.5 20 19H4z" /></Glyph>;
  }
}

export function LineGlyph({ line }: { line: LineStyle }) {
  if (line === 'dotted') return <Glyph className="bt-dotted"><path d="M3.5 12h17" strokeDasharray=".1 4.2" /></Glyph>;
  return <Glyph><path d="M3 12h18" strokeDasharray={line === 'dashed' ? '5 3.5' : undefined} /></Glyph>;
}

export type TextIcon = 'chevron' | 'highlight' | 'bullets' | 'numbers' | 'left' | 'centre';

/** The icons of the text format bar (the approved render). */
export function TextGlyph({ name, className }: { name: TextIcon; className?: string }) {
  switch (name) {
    case 'chevron': return <Glyph className={className}><path d="m6 9 6 6 6-6" /></Glyph>;
    case 'highlight': return <Glyph className={className}><path d="m9 11-6 6v3h9l3-3" /><path d="m22 12-4.6 4.6a2 2 0 0 1-2.8 0l-5.2-5.2a2 2 0 0 1 0-2.8L14 4" /></Glyph>;
    case 'bullets': return <Glyph className={className}><path d="M3.5 6h.01M3.5 12h.01M3.5 18h.01M8 6h13M8 12h13M8 18h13" /></Glyph>;
    case 'numbers': return <Glyph className={className}><path d="M10 6h11M10 12h11M10 18h11" /><path d="M4 6h1v4M4 10h2M6 18H4c0-1 2-2 2-3s-1-1.5-2-1" /></Glyph>;
    case 'left': return <Glyph className={className}><path d="M3 6h18M3 12h12M3 18h15" /></Glyph>;
    case 'centre': return <Glyph className={className}><path d="M3 6h18M6 12h12M5 18h14" /></Glyph>;
  }
}
