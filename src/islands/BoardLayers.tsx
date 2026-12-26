/**
 * The board's layers, drawn around a question box that BoardFrame holds: the paper, the writing surface, the tool palette on
 * the side, the controls along the bottom, the zoom, the hide-tools (eye) focus mode and the tachyyy stopwatch. The model
 * (strokes, tools, zoom, palm rejection, pen pressure) is BoardModel in src/lib/math-board/board.ts.
 *
 * Whiteboard in Light, chalkboard in Evening (the --mb-* tokens). The board is aria-hidden and never needed to answer: the
 * writing surface listens for pointer events through addEventListener, so a screen reader is never offered a pointer-only
 * control, and every tool is also a real button.
 *
 * The marks that go over the question box (highlighter, eraser) are drawn into the box through a portal, so the question
 * box's own markup is never rebuilt when this code arrives (on the study pages it is loaded after the page opens).
 */
import { createPortal } from 'react-dom';
import { useCallback, useEffect, useLayoutEffect, useReducer, useRef, useState, type ReactNode, type RefObject } from 'react';
import { TwoFingerScroll } from '../lib/math-board/twofinger';
import { freeSpot, type Rect } from '../lib/math-board/selection';
import type { ShapeKind, XY } from '../lib/math-board/shapes';
import { BoardModel, DEFAULT_SHAPE, PAPER_NAMES, ZOOM_FLOOR, zoomLabel, toLocal, type PointerInput, type Stroke, type ToolId } from '../lib/math-board/board';
import { setVars } from './BoardFrame';
import { IconButton, TachyyyTile } from './ScratchBoardParts';
import BoardMoreTools from './BoardMoreTools';
import BoardToolbar, { COVERING } from './BoardToolbar';
import BoardSelection from './BoardSelection';
import BoardText from './BoardText';
import { BarGlyph } from './BoardToolIcons';


/** What the parts a page puts on the board (top bar, panels) may read and do. */
export interface ShellApi {
  focus: boolean;
  toggleFocus: () => void;
  /** Seconds on the tachyyy stopwatch, or null while it is off. */
  race: number | null;
  /** "m:ss" while the stopwatch runs, else an empty string. */
  clock: string;
  toggleRace: () => void;
}

export interface BoardLayersProps {
  layout: 'math' | 'page';
  /** Changes when a new question opens: the writing area is emptied (ink stays within one question). */
  questionKey?: string | number;
  /** The bar along the top: the math page's back button, breadcrumb, logo and tools, or the page layout's small cluster. */
  top: (api: ShellApi) => ReactNode;
  /** Floating panels (the calculator), drawn above the board. */
  panels?: (api: ShellApi) => ReactNode;
  /** Called when the tools are hidden or shown again. */
  onFocusChange?: (focus: boolean) => void;
  /** The question box's stage, drawn between the palette and the panels (the math pages' reading order). Left out where the page draws it itself. */
  stage?: ReactNode;
  rootRef: RefObject<HTMLDivElement | null>;
  boxRef: RefObject<HTMLDivElement | null>;
  /** Where the marks that go over the box are drawn (inside the box, see BoardFrame). */
  marksRef: RefObject<HTMLDivElement | null>;
}

/** The class of a mark: pen ink or highlighter colour, and a dashed or dotted line style on a shape. */
const strokeClass = (s: Stroke) => `mb-stroke mb-${s.tool === 'hi' ? 'hl' : 'ink'}-${s.ink}${s.shape && s.shape.line !== 'solid' ? ` mb-dash-${s.shape.line}` : ''}`;

export default function BoardLayers({ layout, questionKey, top, panels, stage, onFocusChange, rootRef, boxRef, marksRef }: BoardLayersProps) {
  const model = useRef<BoardModel>(null as unknown as BoardModel);
  if (!model.current) model.current = new BoardModel();
  const m = model.current;
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  const padRef = useRef<HTMLDivElement>(null);
  const [marksEl, setMarksEl] = useState<HTMLDivElement | null>(null);
  const [focus, setFocus] = useState(false);
  const [race, setRace] = useState<number | null>(null);
  const [toolsOpen, setToolsOpen] = useState(false);

  // Every question opens on an empty writing area (the sample handwriting is retired); a new question clears the last one's ink.
  const lastKey = useRef(questionKey);
  useEffect(() => {
    if (lastKey.current === questionKey) return;
    lastKey.current = questionKey;
    m.reset();
    fingers.current.reset();
    redraw();
  }, [questionKey, m]);

  // The question box shrinks with the zoom; the action row inside counter-scales (CSS zoom) so its buttons stay 44 px.
  useLayoutEffect(() => {
    const root = rootRef.current;
    setVars(root, { '--mb-zoom': m.zoom });
    root?.setAttribute('data-zoom', String(m.zoom));
    root?.setAttribute('data-floor', String(ZOOM_FLOOR));
    root?.setAttribute('data-focus', focus ? 'true' : 'false');
    setMarksEl(marksRef.current);
  });

  // tachyyy mode: a plain stopwatch to race (one tick a second).
  useEffect(() => {
    if (race === null) return;
    const t = window.setInterval(() => setRace((s) => (s === null ? s : s + 1)), 1000);
    return () => window.clearInterval(t);
  }, [race === null]); // eslint-disable-line react-hooks/exhaustive-deps

  const inputFrom = useCallback((e: PointerEvent): PointerInput => {
    const pad = padRef.current!.getBoundingClientRect();
    const box = boxRef.current!.getBoundingClientRect();
    const r1 = (n: number) => Math.round(n * 10) / 10;
    return { board: [r1(e.clientX - pad.left), r1(e.clientY - pad.top)], box: toLocal(e.clientX, e.clientY, box, m.zoom), pressure: e.pressure, pointerType: e.pointerType, shift: e.shiftKey };
  }, [m]);

  // One finger draws; a second finger on the pad takes back the stroke and scrolls the page (the pad is touch-action: none).
  const fingers = useRef(new TwoFingerScroll());
  const onDown = (e: PointerEvent) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (e.pointerType === 'touch') {
      const f = fingers.current.down(e.pointerId, e.clientX, e.clientY);
      if (f.kind === 'start-scroll') { m.cancel(); redraw(); return; }
      if (f.kind === 'ignore') return;
    }
    if (m.down(inputFrom(e), performance.now())) {
      try { padRef.current?.setPointerCapture(e.pointerId); } catch { /* the pointer is gone */ }
      // preventDefault keeps the browser from blurring a focused text field, so drawing hands the focus back (and the phone dock returns).
      const typing = document.activeElement;
      if (typing instanceof HTMLElement && typing.matches('textarea, input:not([type="radio"], [type="checkbox"], [type="button"], [type="submit"], [type="range"], [type="file"])')) typing.blur();
      e.preventDefault();
    }
    redraw();
  };
  const onMove = (e: PointerEvent) => {
    if (e.pointerType === 'touch') {
      const dy = fingers.current.move(e.pointerId, e.clientX, e.clientY);
      if (fingers.current.active) { if (dy) window.scrollBy(0, dy); return; }
    }
    const native = e as PointerEvent & { getCoalescedEvents?: () => PointerEvent[] };
    const list = (m.active && native.getCoalescedEvents?.()) || [];
    if (list.length > 1) {
      const pad = padRef.current!.getBoundingClientRect();
      const box = boxRef.current!.getBoundingClientRect();
      for (const c of list) m.move({ board: [Math.round((c.clientX - pad.left) * 10) / 10, Math.round((c.clientY - pad.top) * 10) / 10], box: toLocal(c.clientX, c.clientY, box, m.zoom), pressure: c.pressure, pointerType: c.pointerType, shift: c.shiftKey }, performance.now());
    } else m.move(inputFrom(e), performance.now());
    if (m.active) redraw();
  };
  const onUp = (e: PointerEvent) => {
    if (e.pointerType === 'touch') {
      const was = fingers.current.active;
      fingers.current.up(e.pointerId);
      if (was) return;
    }
    m.up({ pointerType: e.pointerType }, performance.now());
    redraw();
  };

  // The writing surface is a drawing area only (aria-hidden); every question and tool works from the keyboard without it.
  // Its pointer listeners are added here rather than as props, so the page never offers a pointer-only control to a screen reader.
  const padHandlers = useRef({ onDown, onMove, onUp });
  padHandlers.current = { onDown, onMove, onUp };
  useEffect(() => {
    const pad = padRef.current;
    if (!pad) return;
    const down = (e: PointerEvent) => padHandlers.current.onDown(e);
    const move = (e: PointerEvent) => padHandlers.current.onMove(e);
    const up = (e: PointerEvent) => padHandlers.current.onUp(e);
    // The browser took a finger away (a system gesture, a lost capture): stop following it, so a scroll never gets stuck on.
    const lost = (e: PointerEvent) => { if (e.pointerType === 'touch') fingers.current.up(e.pointerId); };
    pad.addEventListener('pointerdown', down);
    pad.addEventListener('pointermove', move);
    pad.addEventListener('pointerup', up);
    pad.addEventListener('pointercancel', up);
    pad.addEventListener('lostpointercapture', lost);
    return () => {
      pad.removeEventListener('pointerdown', down);
      pad.removeEventListener('pointermove', move);
      pad.removeEventListener('pointerup', up);
      pad.removeEventListener('pointercancel', up);
      pad.removeEventListener('lostpointercapture', lost);
    };
  }, []);

  const act = (fn: () => void) => () => { fn(); redraw(); };
  /** Tapping the highlighter, select or eraser again hands the page back to the question (no tool). */
  const chooseTool = (t: ToolId) => act(() => m.setTool(m.tool === t && COVERING.includes(t) ? 'hand' : t));
  /** Enter on a shape: drops it on the free spot nearest the board's centre (clear of the question box and the open bar), selected. */
  /** The free spot nearest the board's centre for something of this size: clear of the question box, the open tools bar and the text already there. */
  const freeAt = (size: { w: number; h: number }): XY | null => {
    const pad = padRef.current?.getBoundingClientRect();
    if (!pad) return null;
    const rel = (el: Element | null): Rect | null => {
      const r = el?.getBoundingClientRect();
      return r && r.width > 0 ? { x: r.left - pad.left, y: r.top - pad.top, w: r.width, h: r.height } : null;
    };
    const avoid = [rel(boxRef.current), rel(document.querySelector('[data-testid="tools-bar"]')), rel(document.querySelector('[data-testid="tools-close"]')), ...m.texts.map((t) => m.textRect(t))].filter((r): r is Rect => r !== null);
    return freeSpot({ w: pad.width, h: pad.height }, size, avoid);
  };
  const placeShape = (kind: ShapeKind) => {
    const at = freeAt({ w: DEFAULT_SHAPE * 1.2, h: DEFAULT_SHAPE * 0.8 });
    if (!at) return;
    m.placeShape(kind, at);
    redraw();
  };
  /** Enter on the Text tile: a box of text starts on the free spot nearest the middle (clear of the question, the open tools and other text), ready to type. */
  const startText = () => {
    m.setTool('text');
    const w = 150;
    const h = 36;
    const at = freeAt({ w, h });
    if (at) m.createText([at[0] - w / 2, at[1] - h / 2]); else m.placeText();
    redraw();
  };
  /** Closing the bar keeps a tool that stays under the box (pen, shapes); one that covers the question steps back to the pen. */
  const setOpen = (open: boolean) => {
    setToolsOpen(open);
    if (!open) {
      if (m.tool === 'hand' || m.tool === 'text' || COVERING.includes(m.tool)) m.setTool('pen');
      // The button that opens the bar is in the dock on a tablet or phone: focus goes to whichever one is on screen.
      requestAnimationFrame(() => Array.from(document.querySelectorAll<HTMLElement>('[data-bt-open]')).find((b) => b.offsetParent !== null)?.focus());
    }
    redraw();
  };
  /** Hiding the tools hands the page back to the question: a covering tool (highlighter, eraser) steps aside and comes back when the tools do. */
  const stashed = useRef<ToolId | null>(null);
  const toggleFocus = () => {
    if (!focus && m.overBox) { stashed.current = m.tool; m.setTool('hand'); }
    else if (focus && stashed.current) { m.setTool(stashed.current); stashed.current = null; }
    setFocus(!focus);
    onFocusChange?.(!focus);
    redraw();
  };
  const toggleRace = () => setRace((r) => (r === null ? 0 : null));

  const api: ShellApi = {
    focus, toggleFocus, race, toggleRace,
    clock: race === null ? '' : `${Math.floor(race / 60)}:${String(race % 60).padStart(2, '0')}`,
  };
  const paperLabel = `Paper: ${PAPER_NAMES[m.paper]}. Tap to change`;
  const covering = m.overBox;

  const boardCtl = (
    <>
      <IconButton icon={m.paper} label={paperLabel} variant="bare" onClick={act(() => m.cyclePaper())} testId="paper" />
      <IconButton icon="undo" label="Undo" variant="bare" onClick={act(() => m.undo())} testId="undo" />
      <IconButton icon="redo" label="Redo" variant="bare" onClick={act(() => m.redo())} testId="redo" />
      <IconButton icon="wipe" label="Wipe the board clean" variant="bare" onClick={act(() => m.wipe())} testId="wipe" />
    </>
  );
  const zoomCtl = (
    <>
      <IconButton icon="zoomout" label="Zoom out: more room to write" variant="bare" onClick={act(() => m.zoomOut())} testId="zoom-out" />
      <IconButton icon="zoomin" label="Zoom in" variant="bare" onClick={act(() => m.zoomIn())} testId="zoom-in" />
      {m.zoomed ? <span className="mb-pct" data-testid="zoom-pct">{zoomLabel(m.zoom)}</span> : null}
    </>
  );

  return (
    <>
        <div className="mb-paper" data-paper={m.paper} aria-hidden="true" data-testid="board-paper" />
        <svg className="mb-grain" aria-hidden="true" focusable="false">
          <filter id="mb-chalk" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves="2" /><feColorMatrix type="saturate" values="0" /></filter>
          <rect width="100%" height="100%" fill="none" filter="url(#mb-chalk)" />
        </svg>

        <div
          className="mb-pad"
          ref={padRef}
          aria-hidden="true"
          data-testid="board-pad"
          data-tool={m.tool}
          data-over={covering ? 'true' : 'false'}
          data-strokes={m.strokes.length}
        >
          <svg className="mb-ink-layer" focusable="false" data-testid="board-strokes">
            {m.under.map((s) => (<path key={s.id} className={strokeClass(s)} d={s.d} strokeWidth={s.w} opacity={s.o} data-tool={s.tool} data-shape={s.shape?.kind} />))}
            {m.anchor ? <circle className="mb-anchor" cx={m.anchor[0]} cy={m.anchor[1]} r={7} data-testid="shape-anchor" /> : null}
          </svg>
        </div>

        <BoardText m={m} redraw={redraw} active={m.tool === 'text' && !focus} />

        {m.tool === 'select' && !focus ? (
          <BoardSelection m={m} act={act} redraw={redraw} moveStart={(e) => padHandlers.current.onDown(e)} toBoard={(e) => { const r = padRef.current!.getBoundingClientRect(); return [Math.round((e.clientX - r.left) * 10) / 10, Math.round((e.clientY - r.top) * 10) / 10]; }} />
        ) : null}

        {top(api)}

        {!focus ? <BoardToolbar m={m} open={toolsOpen} setOpen={setOpen} act={act} chooseTool={chooseTool} placeShape={placeShape} startText={startText} /> : null}

        {stage}

        {panels?.(api)}

        {!focus ? (
          <>
            <div className="mb-dock">
              <div className="mb-dock-l">{boardCtl}<span className="mb-dock-gap" aria-hidden="true" />{zoomCtl}</div>
            </div>
            <section className="mb-strip" aria-label="Writing tools">
              <button type="button" className="mb-tog" aria-label={toolsOpen ? 'Close drawing tools' : 'Open drawing tools'} aria-expanded={toolsOpen} data-bt-open="true" data-testid="tools-open-dock" onClick={() => setOpen(!toolsOpen)}><span><BarGlyph name={m.tool === 'shape' ? 'shapes' : 'pen'} /></span></button>
              <IconButton icon={m.paper} label={paperLabel} variant="bare" onClick={act(() => m.cyclePaper())} />
              <IconButton icon="undo" label="Undo" variant="bare" onClick={act(() => m.undo())} />
              <IconButton icon="wipe" label="Wipe the board clean" variant="bare" onClick={act(() => m.wipe())} hidePhone />
              <BoardMoreTools>
                {layout === 'math' ? <IconButton label="tachyyy mode: race the clock" variant="tach" pressed={race !== null} onClick={toggleRace}><TachyyyTile /></IconButton> : null}
                <IconButton icon="redo" label="Redo" variant="bare" onClick={act(() => m.redo())} />
                {zoomCtl}
                <IconButton icon="wipe" label="Wipe the board clean" variant="bare" onClick={act(() => m.wipe())} />
              </BoardMoreTools>
            </section>
            <div className="mb-more" aria-label="More board controls" role="group">
              <IconButton icon="redo" label="Redo" variant="bare" onClick={act(() => m.redo())} />
              {zoomCtl}
            </div>
          </>
        ) : null}
        {layout === 'math' ? (
          <div className="mb-dock mb-dock-tach">
            <span className="mb-dock-tach-btn">
              <IconButton label="tachyyy mode: race the clock" variant="tach" pressed={race !== null} onClick={toggleRace}><TachyyyTile /></IconButton>
            </span>
          </div>
        ) : null}
      {marksEl ? createPortal(
        <svg className="mb-marks" aria-hidden="true" focusable="false" data-testid="box-marks">
          {m.over.map((s) => (<path key={s.id} className={strokeClass(s)} d={s.d} strokeWidth={s.w} opacity={s.o} data-tool={s.tool} />))}
        </svg>,
        marksEl,
      ) : null}
    </>
  );
}
