import { useLayoutEffect, useRef, type CSSProperties } from 'react';
import { HANDLES, KIND_NAMES, linkName, shapeName, swatchOf, type Diagram, type Selection, type Shape } from './diagram';
import { borderPoint, drawLink, LESSON_LINK_WIDTH, LINK_WIDTH, type Point } from './diagramgeometry';

export interface Editing { id: string; cell?: number }
export interface Rubber { from: string; to: Point; over: string | null }
/** Per-link marks the lesson Check adds (PR 3): a tick or cross and a solid or dashed line, never colour alone. */
export type LinkMarks = Record<string, 'correct' | 'incorrect'>;

const RUBBER_GAP = 16;
/** The point a little short of `to`, on the line from the shape's centre: where the rubber band's arrowhead ends. */
function pulledBack(from: Shape, to: Point, gap: number): Point {
  const c = { x: from.x + from.w / 2, y: from.y + from.h / 2 };
  const len = Math.hypot(to.x - c.x, to.y - c.y) || 1;
  const edge = borderPoint(from, to);
  const room = Math.hypot(to.x - edge.x, to.y - edge.y);
  const back = Math.min(gap, room);
  return { x: to.x - ((to.x - c.x) / len) * back, y: to.y - ((to.y - c.y) / len) * back };
}

export type EditEnd = { text: string; how: 'enter' | 'blur' | 'tab' } | null;

/** Text being typed into a shape. Plain text only: it is read back with innerText and never inserted as HTML. */
function Editable({ value, label, onDone }: { value: string; label: string; onDone: (end: EditEnd) => void }) {
  const ref = useRef<HTMLSpanElement>(null);
  const done = useRef(false);
  useLayoutEffect(() => {
    const el = ref.current!;
    el.textContent = value;
    el.focus({ preventScroll: true });
    const range = document.createRange();
    range.selectNodeContents(el);
    const selection = window.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
    // Only on mount: the text is the student's own from here on.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const finish = (how: 'enter' | 'blur' | 'tab' | 'escape') => {
    if (done.current) return;
    done.current = true;
    onDone(how === 'escape' ? null : { text: (ref.current?.innerText ?? '').replace(/\r/g, '').replace(/\n+$/, ''), how });
  };
  return (
    <span
      ref={ref} className="dg-label" contentEditable suppressContentEditableWarning role="textbox" aria-multiline="true" aria-label={label}
      onBlur={() => finish('blur')}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); finish('enter'); }
        else if (e.key === 'Escape') { e.preventDefault(); finish('escape'); }
        else if (e.key === 'Tab') { e.preventDefault(); finish('tab'); }
      }}
    />
  );
}

interface ShapeProps {
  shape: Shape; selected: boolean; editing: Editing | null; source: boolean; target: boolean; showOrigin: boolean;
  onEditEnd: (end: EditEnd) => void;
}

function ShapeView({ shape, selected, editing, source, target, showOrigin, onEditEnd }: ShapeProps) {
  const mine = editing?.id === shape.id ? editing : null;
  const name = shapeName(shape);
  const label = name === KIND_NAMES[shape.kind] ? name : `${KIND_NAMES[shape.kind]}: ${name}`;
  // Geometry, and nothing else, is set from here: the stylesheet draws everything (see the inline style guard).
  const geometry = {
    '--x': `${shape.x}px`, '--y': `${shape.y}px`, '--w': `${shape.w}px`, '--h': `${shape.h}px`,
    ...(shape.size ? { '--fs': `${shape.size}px` } : {}),
    ...(shape.kind === 'table' ? { '--cols': shape.cols ?? 3, '--rows': shape.rows ?? 3 } : {}),
  } as CSSProperties;
  const cols = shape.cols ?? 3, rows = shape.rows ?? 3;
  return (
    <div
      className="dg-shape" role="button" tabIndex={0} aria-label={label} aria-pressed={selected}
      data-shape={shape.id} data-kind={shape.kind} data-swatch={swatchOf(shape)} data-selected={selected}
      data-dashed={shape.dashed ? 'true' : undefined} data-bold={shape.bold ? 'true' : undefined} data-align={shape.align} data-soft={shape.soft ? 'true' : undefined}
      data-editing={mine ? 'true' : undefined} data-source={source ? 'true' : undefined} data-target={target ? 'true' : undefined}
      style={geometry}
    >
      <div className={shape.kind === 'table' ? 'dg-body dg-table' : 'dg-body'}>
        {shape.kind === 'table'
          ? (shape.cells ?? []).map((text, i) => (
            <div key={i} className="dg-cell" data-cell={i} data-head={i < cols ? 'true' : undefined} data-edge-x={i % cols === cols - 1 ? 'true' : undefined} data-edge-y={Math.floor(i / cols) === rows - 1 ? 'true' : undefined}>
              {mine && mine.cell === i ? <Editable value={text} label={`Cell ${i + 1}`} onDone={onEditEnd} /> : <span className="dg-label">{text}</span>}
            </div>
          ))
          : mine ? <Editable value={shape.text} label="Shape text" onDone={onEditEnd} /> : <span className="dg-label">{shape.text}</span>}
      </div>
      {selected && !mine && HANDLES.map((h) => <span key={h} className="dg-handle" data-h={h} aria-hidden="true" />)}
      {showOrigin && <span className="dg-origin" data-origin={shape.id} aria-hidden="true" />}
    </div>
  );
}

interface Props {
  diagram: Diagram; selection: Selection; editing: Editing | null; source: string | null; hover: string | null;
  rubber: Rubber | null; marks?: LinkMarks; connecting: boolean; onEditEnd: (end: EditEnd) => void;
  /** 1 / zoom: the rubber band stops this far (in world pixels) short of its end dot so the arrowhead shows beside it. */
  inv: number;
}

// The links layer holds focusable connector buttons, so it cannot be hidden or role="img" (that would hide the buttons).
// It is a labelled group instead. The attributes are spread because the source guard cannot model a named group.
const LINKS_SEMANTICS = { role: 'group', 'aria-label': 'Connectors' } as const;

export function DiagramWorld({ diagram, selection, editing, source, hover, rubber, marks, connecting, onEditEnd, inv }: Props) {
  const byId = new Map(diagram.shapes.map((s) => [s.id, s]));
  const rubberFrom = rubber ? byId.get(rubber.from) : undefined;
  const stop = rubber && rubberFrom ? pulledBack(rubberFrom, rubber.to, RUBBER_GAP * inv) : null;
  const ghost: Shape | null = stop ? { id: '', kind: 'box', x: stop.x, y: stop.y, w: 0, h: 0, text: '' } : null;
  const band = rubberFrom && ghost ? drawLink(rubberFrom, ghost, { route: 'straight', head: 'filled' }, LESSON_LINK_WIDTH) : null;
  const dropTarget = rubber?.over ?? (connecting && source ? hover : null);
  return (
    <div className="dg-world">
      <svg className="dg-links" width={1} height={1} {...LINKS_SEMANTICS}>
        {diagram.links.map((link) => {
          const a = byId.get(link.from), b = byId.get(link.to);
          if (!a || !b) return null;
          const drawn = drawLink(a, b, link, LINK_WIDTH);
          const mark = marks?.[link.id];
          const selected = selection?.type === 'link' && selection.id === link.id;
          return (
            <g
              key={link.id} className="dg-link" data-link={link.id} data-swatch={link.swatch} data-selected={selected} data-mark={mark}
              role="button" tabIndex={0} aria-pressed={selected} aria-label={`${linkName(diagram, link)}${mark ? `, ${mark}` : ''}`}
            >
              <path className="dg-link-halo" d={drawn.d} />
              <path className="dg-link-line" d={drawn.d} strokeWidth={LINK_WIDTH} strokeDasharray={link.dashed ? '7 6' : undefined} />
              {drawn.head && <path className="dg-link-head" data-filled={drawn.headFilled} d={drawn.head} strokeWidth={LINK_WIDTH} />}
              <path className="dg-link-hit" d={drawn.d} />
            </g>
          );
        })}
        {band && rubberFrom && (
          <g aria-hidden="true">
            <path className="dg-rubber" d={band.d} strokeWidth={LESSON_LINK_WIDTH} strokeDasharray="7 6" />
            <path className="dg-rubber-head" d={band.head} />
          </g>
        )}
      </svg>
      {diagram.shapes.map((shape) => (
        <ShapeView
          key={shape.id} shape={shape} selected={selection?.type === 'shape' && selection.id === shape.id} editing={editing}
          source={source === shape.id} target={dropTarget === shape.id && source !== shape.id}
          showOrigin={connecting && source === shape.id} onEditEnd={onEditEnd}
        />
      ))}
      {rubber && rubberFrom && <span className="dg-end" aria-hidden="true" data-end style={{ left: rubber.to.x, top: rubber.to.y }} />}
    </div>
  );
}
