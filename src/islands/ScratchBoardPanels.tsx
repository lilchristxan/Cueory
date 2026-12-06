/** The calculator: a floating panel over the board, used by the math pages and by any question page that asks for it (the rounding settings live on the course page, /learn/math). */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { clampPos, defaultPos, DOCK_MARGIN, freeHeight, moveByKey, NO_INSET, readKeysHidden, readPos, writeKeysHidden, writePos, type Inset, type Pos } from '../lib/math-board/calcdock';
import { CALC_KEYS, CALC_START, calcDisplay, calcKey, keyboardToCalc, type CalcState } from '../lib/math-board/calculator';
import { IconButton, Icon, Lab } from './ScratchBoardParts';

export type Panel = 'calc' | null;

/** The open panel, which one the top button toggles, and the calculator's own state. */
export function usePanels(startCalc?: CalcState) {
  const [panel, setPanel] = useState<Panel>(startCalc ? 'calc' : null);
  const [calc, setCalc] = useState<CalcState>(startCalc ?? CALC_START);
  const toggle = (p: Exclude<Panel, null>) => () => setPanel((cur) => (cur === p ? null : p));
  return { panel, setPanel, calc, setCalc, toggle };
}

export function CalculatorPanel({ calc, setCalc, onClose }: { calc: CalcState; setCalc: (fn: (c: CalcState) => CalcState) => void; onClose: () => void }) {
  const onCalcKeys = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); return; }
    const k = keyboardToCalc(e.key);
    if (!k || e.ctrlKey || e.metaKey || e.altKey) return;
    if ((e.target as HTMLElement).tagName === 'BUTTON' && (e.key === 'Enter' || e.key === ' ')) return;
    e.preventDefault();
    setCalc((c) => calcKey(c, k));
  };
  const disp = calcDisplay(calc);
  const panelRef = useRef<HTMLElement>(null);
  const posRef = useRef<Pos | null>(null);
  /** False until the student moves it (or a spot from this session is remembered): until then it sits at the default spot, so showing or hiding the keys keeps it resting on the dock. */
  const movedRef = useRef(readPos() !== null);
  const drag = useRef<{ id: number; sx: number; sy: number; from: Pos; moved: boolean } | null>(null);
  const [keysHidden, setKeysHidden] = useState(readKeysHidden);

  /** The panel stays clear of the header above the board and of the writing tools fixed along the bottom (the phone's solid dock, the tablet's strip and More pill, the desktop's tools row): whatever of them is on screen is measured, not assumed from the window width. */
  const insets = (): Inset => {
    const root = panelRef.current?.closest('.mb-root');
    const shown = (sel: string) => Array.from(root?.querySelectorAll<HTMLElement>(sel) ?? [])
      .filter((el) => getComputedStyle(el).display !== 'none')
      .map((el) => el.getBoundingClientRect())
      .filter((r) => r.width > 0 && r.height > 0);
    const head = shown('.mb-top')[0];
    const tools = shown('.mb-strip, .mb-more, .mb-dock-l').filter((r) => r.top < window.innerHeight && r.bottom > 0);
    const dockTop = tools.length ? Math.min(...tools.map((r) => r.top)) : window.innerHeight;
    return { top: head ? Math.max(0, Math.round(head.bottom - DOCK_MARGIN)) : 0, bottom: Math.max(0, Math.round(window.innerHeight - dockTop)) };
  };
  const measure = () => {
    const vp = { w: window.innerWidth, h: window.innerHeight };
    const inset = insets();
    panelRef.current?.style.setProperty('--calc-max-h', `${freeHeight(vp, inset)}px`);
    const r = panelRef.current?.getBoundingClientRect();
    return { size: { w: r?.width ?? 0, h: r?.height ?? 0 }, vp, inset };
  };
  const place = useCallback((p: Pos) => {
    posRef.current = p;
    panelRef.current?.style.setProperty('--calc-x', `${p.x}px`);
    panelRef.current?.style.setProperty('--calc-y', `${p.y}px`);
  }, []);
  /** Keeps the panel whole inside the free space: after it opens, whenever the window, the tools or the header change size or place, and when the keys are hidden or shown. */
  const fit = useCallback(() => {
    const { size, vp, inset } = measure();
    const cur = movedRef.current ? (posRef.current ?? readPos()) : null;
    place(cur ? clampPos(cur, size, vp, DOCK_MARGIN, inset) : defaultPos(size, vp, inset));
  }, [place]);
  useLayoutEffect(() => { fit(); }, [fit, keysHidden]);
  useEffect(() => {
    const root = panelRef.current?.closest('.mb-root');
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => fit());
    if (ro && panelRef.current) ro.observe(panelRef.current);
    root?.querySelectorAll('.mb-top, .mb-strip, .mb-more, .mb-dock-l').forEach((el) => ro?.observe(el));
    window.addEventListener('resize', fit);
    window.visualViewport?.addEventListener('resize', fit);
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', fit);
      window.visualViewport?.removeEventListener('resize', fit);
    };
  }, [fit]);

  /** Closing returns focus to the calculator button so a keyboard student is not dropped at the top of the page. */
  const close = () => {
    onClose();
    requestAnimationFrame(() => document.querySelector<HTMLElement>('[data-testid="calc-button"]')?.focus());
  };

  const toggleKeys = () => { const next = !keysHidden; writeKeysHidden(next); setKeysHidden(next); };
  const onGrabDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (e.button > 0 || !posRef.current) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { id: e.pointerId, sx: e.clientX, sy: e.clientY, from: posRef.current, moved: false };
  };
  const onGrabMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    const { size, vp, inset } = measure();
    if (!d.moved && Math.abs(e.clientX - d.sx) < 1 && Math.abs(e.clientY - d.sy) < 1) return;
    d.moved = true;
    movedRef.current = true;
    place(clampPos({ x: d.from.x + e.clientX - d.sx, y: d.from.y + e.clientY - d.sy }, size, vp, DOCK_MARGIN, inset));
  };
  const onGrabEnd = (e: React.PointerEvent<HTMLButtonElement>) => {
    const d = drag.current;
    if (d?.id !== e.pointerId) return;
    drag.current = null;
    if (d.moved && posRef.current) writePos(posRef.current);
  };
  const onGrabKey = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    e.currentTarget.dataset.kb = 'true';
    if (!posRef.current) return;
    const { size, vp, inset } = measure();
    const next = moveByKey(posRef.current, e.key, e.shiftKey, size, vp, inset);
    if (!next) return;
    e.preventDefault();
    e.stopPropagation();
    if (next.x === posRef.current.x && next.y === posRef.current.y) return;
    movedRef.current = true;
    place(next);
    writePos(next);
  };

  return (
    <section ref={panelRef} className="mb-panel" data-p="calc" data-keys={keysHidden ? 'hidden' : 'shown'} aria-label="calculator" onKeyDown={onCalcKeys} data-testid="calc-panel">
      <div className="mb-panel-head">
        <button type="button" className="mb-grab" aria-label="calculator, move with arrow keys" data-testid="calc-grab"
          onPointerDown={(e) => { delete e.currentTarget.dataset.kb; onGrabDown(e); }} onBlur={(e) => { delete e.currentTarget.dataset.kb; }} onPointerMove={onGrabMove} onPointerUp={onGrabEnd} onPointerCancel={onGrabEnd} onKeyDown={onGrabKey}>
          <svg className="mb-grip" width="14" height="14" viewBox="0 0 14 14" aria-hidden="true" focusable="false">
            <circle cx="4" cy="3" r="1.3" /><circle cx="10" cy="3" r="1.3" /><circle cx="4" cy="7" r="1.3" /><circle cx="10" cy="7" r="1.3" /><circle cx="4" cy="11" r="1.3" /><circle cx="10" cy="11" r="1.3" />
          </svg>
          <Lab>Calculator</Lab>
        </button>
        <button type="button" className="mb-calc-toggle" onClick={toggleKeys} data-testid="calc-keys-toggle">{keysHidden ? 'Show keys' : 'Hide keys'}</button>
        <IconButton icon="close" label="close the calculator" variant="bare" isize={18} onClick={close} />
      </div>
      <output className="mb-calc-screen" aria-live="polite">
        <span className="mb-calc-top">{disp.top}</span>
        <span className="mb-calc-main" data-testid="calc-main">{disp.main}</span>
      </output>
      <div className="mb-calc-body" hidden={keysHidden} data-testid="calc-body">
        <div className="mb-calc-keys">
          {CALC_KEYS.map(([id, face, name]) => {
            const op = ['div', 'mul', 'sub', 'add', 'C', 'bk', 'lp', 'rp', 'pct'].includes(id);
            return (
              <button key={id} type="button" className="mb-key" data-op={op ? 'true' : undefined} aria-label={name} onClick={() => setCalc((c) => calcKey(c, face))}>
                {id === 'bk' ? <Icon name="bksp" size={18} /> : face}
              </button>
            );
          })}
        </div>
        <button type="button" className="mb-key-eq" aria-label="equals" onClick={() => setCalc((c) => calcKey(c, '='))}>=</button>
      </div>
    </section>
  );
}
