/**
 * The Select tool's dashed box: the one being dragged out, and the one around what is selected, with eight resize handles
 * and a small Duplicate / Delete bar. Dragging inside the box moves it (the board's own pointer code does that); the handles
 * resize it. The same things work from the keyboard: arrow keys move, plus and minus resize, Backspace or Delete removes,
 * Escape lets go. The box is a focusable group; the handles are drawing only.
 */
import { useEffect, useLayoutEffect, useRef, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react';
import type { BoardModel } from '../lib/math-board/board';
import { HANDLES, HANDLE_NAMES, nudgeFor, type HandleId, type Rect } from '../lib/math-board/selection';
import type { XY } from '../lib/math-board/shapes';
import { setVars } from './BoardFrame';
import { BarGlyph } from './BoardToolIcons';

interface Props {
  m: BoardModel;
  act: (fn: () => void) => () => void;
  /** The same handler the writing surface uses for a pointer going down: it moves the selection. */
  moveStart: (e: PointerEvent) => void;
  /** A pointer's place on the board, in board pixels. */
  toBoard: (e: { clientX: number; clientY: number }) => XY;
  redraw: () => void;
}

const place = (el: HTMLElement | null, r: Rect | null) => {
  if (el && r) setVars(el, { '--bt-x': `${r.x}px`, '--bt-y': `${r.y}px`, '--bt-w': `${r.w}px`, '--bt-h': `${r.h}px` });
};

export default function BoardSelection({ m, act, moveStart, toBoard, redraw }: Props) {
  const frameRef = useRef<HTMLDivElement>(null);
  const marqueeRef = useRef<HTMLDivElement>(null);
  const miniRef = useRef<HTMLDivElement>(null);
  const rect = m.selectionRect;
  const count = m.selection.length;
  const had = useRef(0);

  useLayoutEffect(() => {
    place(frameRef.current, rect);
    place(marqueeRef.current, m.marquee);
    // The action bar stays fully on the board at either edge: it lines up with the box's right side, then is pulled in by its measured width.
    const f = frameRef.current;
    const mini = miniRef.current;
    if (f && mini && rect) {
      const width = (f.offsetParent as HTMLElement | null)?.clientWidth ?? 0;
      const bar = mini.offsetWidth;
      // The open tools bar sits above the box: when the action bar would be behind it, it starts to the bar's right instead.
      let min = 8;
      const tools = document.querySelector<HTMLElement>('[data-testid="tools-bar"]');
      const parent = f.offsetParent as HTMLElement | null;
      if (tools && parent) {
        const t = tools.getBoundingClientRect();
        const pr = parent.getBoundingClientRect();
        const top = rect.y < 80 ? rect.y + rect.h + 14 : rect.y - 66;
        if (t.width > 0 && top < t.bottom - pr.top && top + mini.offsetHeight > t.top - pr.top) min = Math.max(min, t.right - pr.left + 8);
      }
      const left = Math.max(min, Math.min(rect.x + rect.w - bar, width - bar - 8));
      setVars(f, { '--bt-mini-l': `${Math.round(left - rect.x)}px` });
    }
  });
  // A new selection takes the keyboard, so Backspace and the arrow keys work at once.
  useEffect(() => {
    if (count > 0 && had.current === 0 && !m.active) frameRef.current?.focus({ preventScroll: true });
    had.current = count;
  });

  const onKey = (e: ReactKeyboardEvent) => {
    const nudge = nudgeFor(e.key, e.shiftKey);
    if (nudge) { e.preventDefault(); act(() => m.nudge(nudge[0], nudge[1]))(); return; }
    if (e.key === '+' || e.key === '=') { e.preventDefault(); act(() => m.grow())(); return; }
    if (e.key === '-' || e.key === '_') { e.preventDefault(); act(() => m.shrink())(); return; }
    if (e.key === 'Backspace' || e.key === 'Delete') { e.preventDefault(); act(() => m.deleteSelection())(); document.querySelector<HTMLElement>('[data-testid="tool-select"]')?.focus(); return; }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'd') { e.preventDefault(); act(() => m.duplicate())(); return; }
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); if (m.placing) { act(() => m.togglePlacing())(); return; } act(() => m.clearSelection())(); document.querySelector<HTMLElement>('[data-testid="tool-select"]')?.focus(); }
  };

  const grab = (h: HandleId) => (e: ReactPointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    if (!m.beginResize(h)) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    redraw();
  };
  const drag = (e: ReactPointerEvent<HTMLButtonElement>) => {
    if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
    m.resizeTo(toBoard(e));
    redraw();
  };
  const drop = (e: ReactPointerEvent<HTMLButtonElement>) => {
    if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
    m.endResize();
    redraw();
  };

  return (
    <>
      {m.marquee ? <div className="bt-marquee" ref={marqueeRef} aria-hidden="true" data-testid="select-marquee" /> : null}
      {rect && count > 0 ? (
        <div
          className="bt-frame"
          ref={frameRef}
          role="group"
          tabIndex={0}
          aria-label={`${count} ${count === 1 ? 'item' : 'items'} selected. Arrow keys move, plus and minus resize, Backspace deletes, Escape lets go.`}
          data-testid="select-frame"
          data-flip={rect.y < 80 ? 'true' : undefined}
          onKeyDown={onKey}
          onPointerDown={(e) => { if (e.target === e.currentTarget && e.button === 0) { e.preventDefault(); moveStart(e.nativeEvent); } }}
        >
          {HANDLES.map((h) => (
            <button key={h} type="button" tabIndex={-1} className="bt-h" data-h={h} data-handle-name={HANDLE_NAMES[h]} aria-label={`Resize from ${HANDLE_NAMES[h]}`} aria-hidden="true" onPointerDown={grab(h)} onPointerMove={drag} onPointerUp={drop} onPointerCancel={drop} />
          ))}
          <div className="bt-mini" ref={miniRef}>
            <button type="button" className="bt-f" aria-label={m.placing ? 'Move: tap the board where the middle should go' : 'Move'} aria-pressed={m.placing} onClick={act(() => m.togglePlacing())} data-testid="mini-move"><BarGlyph name="move" /></button>
            <button type="button" className="bt-f" aria-label="Bigger" onClick={act(() => m.grow())} data-testid="mini-bigger"><BarGlyph name="bigger" /></button>
            <button type="button" className="bt-f" aria-label="Smaller" onClick={act(() => m.shrink())} data-testid="mini-smaller"><BarGlyph name="smaller" /></button>
            <button type="button" className="bt-f" aria-label="Duplicate" onClick={act(() => m.duplicate())} data-testid="mini-duplicate"><BarGlyph name="duplicate" /></button>
            <button type="button" className="bt-f" aria-label="Delete (Backspace)" onClick={act(() => m.deleteSelection())} data-testid="mini-delete"><BarGlyph name="delete" /></button>
          </div>
        </div>
      ) : null}
    </>
  );
}
