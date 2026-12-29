import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react';
import { Geometry, Placed, Stage, TextNode, type Picture, type Size } from './Canvas';
import { Icon, type IconName } from './icons';
import {
  boxFromPoints,
  boxesTouch,
  canGroup,
  canUngroup,
  cardWords,
  cardsOf,
  clamp,
  defaultBox,
  defaultPolygon,
  expandToGroups,
  groupShapes,
  isMask,
  makePolygon,
  makeShape,
  makeText,
  moveShapes,
  removeShapes,
  resizeBox,
  scaleShapes,
  ungroupShapes,
  unionBox,
  zoomBy,
  NUDGE,
  type Box,
  type Handle,
  type Mode,
  type Point,
  type Shape,
  type Tool,
} from './model';
import { LABELIT_MAX_SHAPES, LABELIT_SHAPE_LIMIT_MESSAGE } from './work';

const HANDLES: Handle[] = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];
const TOOLS: { tool: Tool; name: string; icon: IconName }[] = [
  { tool: 'select', name: 'Select', icon: 'select' },
  { tool: 'rect', name: 'Rectangle', icon: 'rect' },
  { tool: 'ellipse', name: 'Ellipse', icon: 'ellipse' },
  { tool: 'polygon', name: 'Polygon', icon: 'polygon' },
  { tool: 'text', name: 'Text', icon: 'text' },
];
export const MODES: { value: Mode; name: string }[] = [
  { value: 'all', name: 'Hide all, guess one' },
  { value: 'one', name: 'Hide one, guess one' },
];
const kindName: Record<Shape['kind'], string> = { rect: 'Rectangle', ellipse: 'Ellipse', polygon: 'Polygon', text: 'Text' };
/** A tap inside this many pixels of the first corner closes a polygon. */
const CLOSE_DISTANCE = 12;
/** A drag shorter than this, in pixels, is a click. */
const CLICK_DISTANCE = 4;

type Drag =
  | { type: 'move'; start: Point; orig: Shape[] }
  | { type: 'resize'; start: Point; handle: Handle; orig: Shape[]; box: Box }
  | { type: 'draw'; kind: 'rect' | 'ellipse'; start: Point }
  | { type: 'marquee'; start: Point; additive: boolean }
  | { type: 'text'; start: Point };

export function ModeChoice({ mode, onMode }: { mode: Mode; onMode: (mode: Mode) => void }) {
  return (
    <div role="radiogroup" aria-label="Mode" className="li-modes">
      {MODES.map(({ value, name }) => (
        <button key={value} type="button" role="radio" aria-checked={mode === value} onClick={() => onMode(value)} className="li-option">
          <span className="li-radio" aria-hidden="true" />
          {name}
        </button>
      ))}
    </div>
  );
}

interface Props {
  picture: Picture;
  shapes: Shape[];
  onShapes: (next: Shape[]) => void;
  newId: (prefix: string) => string;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  mode: Mode;
  onMode: (mode: Mode) => void;
  header: string;
  onHeader: (value: string) => void;
  extra: string;
  onExtra: (value: string) => void;
  signInHref: string;
  onStudy: () => void;
}

export function Editor({ picture, shapes, onShapes, newId, canUndo, canRedo, onUndo, onRedo, mode, onMode, header, onHeader, extra, onExtra, signInHref, onStudy }: Props) {
  const [tool, setTool] = useState<Tool>('select');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [zoom, setZoom] = useState(1);
  const [preview, setPreview] = useState<Shape[] | null>(null);
  const [draft, setDraft] = useState<Box | null>(null);
  const [marquee, setMarquee] = useState<Box | null>(null);
  const [poly, setPoly] = useState<Point[]>([]);
  const [hover, setHover] = useState<Point | null>(null);
  const [textAt, setTextAt] = useState<Point | null>(null);
  const [said, setSaid] = useState('');
  const stage = useRef<HTMLDivElement | null>(null);
  const svg = useRef<SVGSVGElement>(null);
  const drag = useRef<Drag | null>(null);
  const moved = useRef(false);
  const size = useRef<Size>({ w: 1, h: 1 });

  const aspect = picture.width / picture.height;
  const selected = selectedIds.filter((id) => shapes.some((s) => s.id === id));
  const shown = preview ? shapes.map((s) => preview.find((p) => p.id === s.id) ?? s) : shapes;
  const selectedShapes = shown.filter((s) => selected.includes(s.id));
  const selectionBox = unionBox(selectedShapes);
  const cards = cardsOf(shapes);
  const masks = shapes.filter(isMask);

  useEffect(() => {
    if (tool !== 'polygon') setPoly([]);
    if (tool !== 'text') closeText();
  }, [tool]);

  const toRel = (event: { clientX: number; clientY: number }): Point => {
    const rect = stage.current!.getBoundingClientRect();
    return { x: clamp((event.clientX - rect.left) / rect.width, 0, 1), y: clamp((event.clientY - rect.top) / rect.height, 0, 1) };
  };
  const pixels = (a: Point, b: Point) => Math.hypot((a.x - b.x) * size.current.w, (a.y - b.y) * size.current.h);

  const commit = (next: Shape[], words: string, nextSelected?: string[]) => {
    onShapes(next);
    if (nextSelected) setSelectedIds(nextSelected);
    setSaid(`${words} ${cardWords(cardsOf(next).length)}.`);
  };

  const [full, setFull] = useState(false);
  const addShape = (shape: Shape | undefined) => {
    if (!shape) return;
    if (shapes.length >= LABELIT_MAX_SHAPES) {
      setFull(true);
      return;
    }
    commit([...shapes, shape], `${kindName[shape.kind]} added.`, [shape.id]);
  };

  const closePolygon = (points: Point[]) => {
    setPoly([]);
    setHover(null);
    addShape(makePolygon(points, newId('s')));
  };

  const remove = () => {
    if (selected.length === 0) return;
    commit(removeShapes(shapes, selected), 'Removed.', []);
  };
  const group = () => {
    if (!canGroup(shapes, selected)) return;
    const id = newId('g');
    const next = groupShapes(shapes, selected, id);
    commit(next, 'Grouped.', expandToGroups(next, selected));
  };
  const ungroup = () => {
    if (!canUngroup(shapes, selected)) return;
    commit(ungroupShapes(shapes, selected), 'Ungrouped.');
  };

  const place = (kind: Tool, at: Point) => {
    if (kind === 'rect' || kind === 'ellipse') addShape(makeShape(kind, defaultBox(at), newId('s')));
    else if (kind === 'polygon') addShape(defaultPolygon(at, newId('s')));
    else if (kind === 'text') openText(at);
  };

  const textOpen = useRef(false);
  const openText = (at: Point) => {
    textOpen.current = true;
    setTextAt(at);
  };
  const closeText = () => {
    textOpen.current = false;
    setTextAt(null);
  };
  const finishText = (value: string) => {
    if (!textOpen.current) return;
    const at = textAt;
    closeText();
    if (at) addShape(makeText(value, at, newId('t'), aspect));
  };

  /* ---- pointer ---- */
  const startDrag = (event: ReactPointerEvent, next: Drag) => {
    drag.current = next;
    moved.current = false;
    svg.current?.setPointerCapture(event.pointerId);
  };

  const onShapeDown = (event: ReactPointerEvent<SVGSVGElement>, shape: Shape) => {
    const ids = expandToGroups(shapes, [shape.id]);
    const additive = event.shiftKey || event.ctrlKey || event.metaKey;
    let next = selected;
    if (additive) next = ids.every((id) => selected.includes(id)) ? selected.filter((id) => !ids.includes(id)) : [...new Set([...selected, ...ids])];
    else if (!ids.every((id) => selected.includes(id))) next = ids;
    setSelectedIds(next);
    startDrag(event, { type: 'move', start: toRel(event), orig: shapes.filter((s) => next.includes(s.id)) });
  };

  const onHandleDown = (event: ReactPointerEvent<HTMLElement>, handle: Handle) => {
    event.stopPropagation();
    event.preventDefault();
    if (!selectionBox) return;
    startDrag(event, { type: 'resize', start: toRel(event), handle, orig: selectedShapes, box: selectionBox });
  };

  const onDown = (event: ReactPointerEvent<SVGSVGElement>) => {
    if (event.button !== 0) return;
    const at = toRel(event);
    const hit = (event.target as Element).closest('[data-shape-id]');
    const hitShape = hit ? shapes.find((s) => s.id === hit.getAttribute('data-shape-id')) : undefined;
    if (tool === 'select' && hitShape) onShapeDown(event, hitShape);
    else if (tool === 'select') {
      startDrag(event, { type: 'marquee', start: at, additive: event.shiftKey });
    } else if (tool === 'rect' || tool === 'ellipse') {
      startDrag(event, { type: 'draw', kind: tool, start: at });
    } else if (tool === 'polygon') {
      if (poly.length >= 3 && pixels(poly[0]!, at) < CLOSE_DISTANCE) closePolygon(poly);
      else if (event.detail >= 2 && poly.length >= 3) closePolygon(poly);
      else setPoly([...poly, at]);
    } else if (tool === 'text') {
      // The text box opens on release, after the browser has finished moving focus for this press.
      startDrag(event, { type: 'text', start: at });
    }
  };

  const onMove = (event: ReactPointerEvent<SVGSVGElement>) => {
    const at = toRel(event);
    if (tool === 'polygon' && poly.length > 0) setHover(at);
    const current = drag.current;
    if (!current) return;
    if (pixels(current.start, at) > CLICK_DISTANCE) moved.current = true;
    if (!moved.current) return;
    if (current.type === 'move') setPreview(moveShapes(current.orig, at.x - current.start.x, at.y - current.start.y));
    else if (current.type === 'resize') {
      setPreview(scaleShapes(current.orig, current.box, resizeBox(current.box, current.handle, at.x - current.start.x, at.y - current.start.y)));
    } else if (current.type === 'draw') setDraft(boxFromPoints(current.start, at));
    else setMarquee(boxFromPoints(current.start, at));
  };

  const onUp = (event: ReactPointerEvent<SVGSVGElement>) => {
    const current = drag.current;
    drag.current = null;
    if (svg.current?.hasPointerCapture(event.pointerId)) svg.current.releasePointerCapture(event.pointerId);
    const final = preview;
    const box = draft;
    const net = marquee;
    setPreview(null);
    setDraft(null);
    setMarquee(null);
    if (!current) return;
    if (current.type === 'move' || current.type === 'resize') {
      if (final && moved.current) commit(shapes.map((s) => final.find((p) => p.id === s.id) ?? s), current.type === 'move' ? 'Moved.' : 'Resized.');
    } else if (current.type === 'text') {
      openText(toRel(event));
    } else if (current.type === 'draw') {
      if (box && moved.current) addShape(makeShape(current.kind, box, newId('s')));
    } else if (net && moved.current) {
      const hit = shapes.filter((s) => boxesTouch(s, net)).map((s) => s.id);
      const ids = expandToGroups(shapes, hit);
      setSelectedIds(current.additive ? [...new Set([...selected, ...ids])] : ids);
    } else if (!current.additive) setSelectedIds([]);
  };

  /* ---- keyboard ---- */
  const nudge = (key: string, resize: boolean) => {
    if (!selectionBox) return false;
    const step = NUDGE;
    const dx = key === 'ArrowRight' ? step : key === 'ArrowLeft' ? -step : 0;
    const dy = key === 'ArrowDown' ? step : key === 'ArrowUp' ? -step : 0;
    if (dx === 0 && dy === 0) return false;
    const next = resize
      ? scaleShapes(selectedShapes, selectionBox, resizeBox(selectionBox, 'se', dx, dy))
      : moveShapes(selectedShapes, dx, dy);
    onShapes(shapes.map((s) => next.find((n) => n.id === s.id) ?? s));
    setSaid(resize ? 'Resized.' : 'Moved.');
    return true;
  };

  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    const target = event.target as HTMLElement;
    if (target.closest('input, textarea')) return;
    const mod = event.ctrlKey || event.metaKey;
    const key = event.key;
    const inCanvas = Boolean(target.closest('.li-canvas'));
    if (mod && key.toLowerCase() === 'z') {
      event.preventDefault();
      if (event.shiftKey) onRedo();
      else onUndo();
    } else if (mod && key.toLowerCase() === 'y') {
      event.preventDefault();
      onRedo();
    } else if (mod && key.toLowerCase() === 'g') {
      event.preventDefault();
      if (event.shiftKey) ungroup();
      else group();
    } else if (!inCanvas) {
      return;
    } else if (key === 'Delete' || key === 'Backspace') {
      if (selected.length > 0) {
        event.preventDefault();
        remove();
      }
    } else if (key.startsWith('Arrow')) {
      if (nudge(key, event.shiftKey)) event.preventDefault();
    } else if (key === 'Escape') {
      if (poly.length > 0) {
        setPoly([]);
        setHover(null);
      } else setSelectedIds([]);
    } else if (key === 'Enter' || key === ' ') {
      const onShape = target.closest('[data-shape]');
      if (onShape) {
        event.preventDefault();
        const ids = expandToGroups(shapes, [onShape.getAttribute('data-shape')!]);
        const additive = event.shiftKey;
        setSelectedIds(additive ? [...new Set([...selected, ...ids])] : ids);
      } else if (tool === 'polygon' && poly.length >= 3) {
        event.preventDefault();
        closePolygon(poly);
      } else if (tool !== 'select') {
        event.preventDefault();
        place(tool, { x: 0.5, y: 0.5 });
      }
    }
  };

  const maskNumber = new Map(masks.map((s, i) => [s.id, i + 1]));
  const groups = [...new Set(shown.filter((s) => s.group).map((s) => s.group!))];

  return (
    <div className="li-work" onKeyDown={onKeyDown}>
      <div role="toolbar" aria-label="Tools" className="li-toolbar">
        {TOOLS.map(({ tool: value, name, icon }) => (
          <button key={value} type="button" className="li-round" aria-label={name} aria-pressed={tool === value} onClick={() => setTool(value)}>
            <Icon name={icon} />
          </button>
        ))}
        <span className="li-rule" aria-hidden="true" />
        <button type="button" className="li-round" aria-label="Group" aria-disabled={!canGroup(shapes, selected)} onClick={group}>
          <Icon name="group" />
        </button>
        <button type="button" className="li-round" aria-label="Ungroup" aria-disabled={!canUngroup(shapes, selected)} onClick={ungroup}>
          <Icon name="ungroup" />
        </button>
        <span className="li-rule" aria-hidden="true" />
        <button type="button" className="li-round" aria-label="Undo" aria-disabled={!canUndo} onClick={() => canUndo && onUndo()}>
          <Icon name="undo" />
        </button>
        <button type="button" className="li-round" aria-label="Redo" aria-disabled={!canRedo} onClick={() => canRedo && onRedo()}>
          <Icon name="redo" />
        </button>
        <button type="button" className="li-round" aria-label="Delete" aria-disabled={selected.length === 0} onClick={remove}>
          <Icon name="delete" />
        </button>
      </div>

      <div className="li-canvas-col">
        <div className="li-scroll">
          <div className="li-canvas" tabIndex={0} role="group" aria-label="Picture. Use the arrow keys to move the selected mask, and Shift with the arrow keys to resize it.">
            <Stage
              picture={picture}
              zoom={zoom}
              variant="edit"
              tool={tool}
              stageRef={(node) => {
                stage.current = node;
                if (node) size.current = { w: node.clientWidth || 1, h: node.clientHeight || 1 };
              }}
              svgRef={svg}
              label={picture.alt}
              onPointerDown={onDown}
              onPointerMove={onMove}
              onPointerUp={onUp}
              onPointerCancel={onUp}
              overlay={
                <>
                  {textAt && (
                    <Placed box={{ x: textAt.x, y: textAt.y, w: 0, h: 0 }} className="li-place">
                      <input
                        className="li-text-input"
                        aria-label="Text"
                        autoFocus
                        onKeyDown={(event) => {
                          event.stopPropagation();
                          if (event.key === 'Enter') finishText(event.currentTarget.value);
                          else if (event.key === 'Escape') closeText();
                        }}
                        onBlur={(event) => finishText(event.currentTarget.value)}
                      />
                    </Placed>
                  )}
                  {shown.map((shape) => {
                    const number = maskNumber.get(shape.id);
                    const name = shape.kind === 'text' ? `Text: ${shape.text}` : `Mask ${number} of ${masks.length}: ${kindName[shape.kind].toLowerCase()}${shape.group ? ', grouped' : ''}`;
                    return (
                      <Placed key={shape.id} box={shape} className="li-place">
                        <button
                          type="button"
                          className="li-focus"
                          data-shape={shape.id}
                          data-selected={selected.includes(shape.id) || undefined}
                          aria-pressed={selected.includes(shape.id)}
                          aria-label={name}
                        />
                      </Placed>
                    );
                  })}
                  {groups.map((id) => {
                    const box = unionBox(shown.filter((s) => s.group === id));
                    return box ? (
                      <Placed key={id} box={{ ...box, h: 0 }} className="li-place">
                        <span className="li-badge">Group</span>
                      </Placed>
                    ) : null;
                  })}
                  {selectionBox && !preview && (
                    <Placed box={selectionBox} className="li-place">
                      <div className="li-frame">
                        {HANDLES.map((handle) => (
                          <button key={handle} type="button" tabIndex={-1} aria-label={`Resize from ${handle}`} className="li-handle" data-handle={handle} onPointerDown={(event) => onHandleDown(event, handle)} />
                        ))}
                      </div>
                    </Placed>
                  )}
                  {marquee && <Placed box={marquee} className="li-marquee" />}
                </>
              }
            >
              {(box) => {
                size.current = box;
                return (
                  <>
                    {shown.map((shape) => {
                      return (
                        <g
                          key={shape.id}
                          className="li-shape"
                          data-shape-id={shape.id}
                          data-selected={selected.includes(shape.id) || undefined}
                        >
                          {shape.kind === 'text' ? <TextNode shape={shape} size={box} /> : <Geometry shape={shape} size={box} className="li-mask" />}
                        </g>
                      );
                    })}
                    {draft && tool !== 'polygon' && (
                      <Geometry shape={{ id: 'draft', kind: tool === 'ellipse' ? 'ellipse' : 'rect', ...draft }} size={box} className="li-draft" />
                    )}
                    {poly.length > 0 && (
                      <polyline
                        className="li-poly-line"
                        points={[...poly, ...(hover ? [hover] : [])].map((p) => `${p.x * box.w},${p.y * box.h}`).join(' ')}
                      />
                    )}
                  </>
                );
              }}
            </Stage>
          </div>
        </div>
        <div className="li-zoom">
          <button type="button" className="li-round" aria-label="Zoom out" onClick={() => setZoom(zoomBy(zoom, -1))}>
            <Icon name="minus" />
          </button>
          <span className="li-zoom-value" aria-live="polite">{`${Math.round(zoom * 100)}%`}</span>
          <button type="button" className="li-round" aria-label="Zoom in" onClick={() => setZoom(zoomBy(zoom, 1))}>
            <Icon name="plus" />
          </button>
          <button type="button" className="li-pill" data-quiet="" onClick={() => setZoom(1)}>
            Fit
          </button>
        </div>
      </div>

      <div className="li-panel">
        <ModeChoice mode={mode} onMode={onMode} />
        <label className="li-field-label">
          Header
          <input className="li-field" value={header} onChange={(event) => onHeader(event.target.value)} />
        </label>
        <label className="li-field-label">
          Back extra
          <textarea className="li-field" value={extra} placeholder="Add a note" onChange={(event) => onExtra(event.target.value)} />
        </label>
        <p className="li-cards" data-testid="card-count">
          {cardWords(cards.length)}
        </p>
        <div className="li-panel-actions">
          <button type="button" className="li-pill" data-quiet="" aria-disabled={cards.length === 0} onClick={() => cards.length > 0 && onStudy()}>
            Study
          </button>
          <a className="li-pill" href={signInHref}>
            Sign in to save
          </a>
        </div>
      </div>
      {full && shapes.length >= LABELIT_MAX_SHAPES && <p className="li-error" role="alert">{LABELIT_SHAPE_LIMIT_MESSAGE}</p>}
      <p className="sr-only" role="status" aria-live="polite" data-testid="li-live">
        {said}
      </p>
    </div>
  );
}
