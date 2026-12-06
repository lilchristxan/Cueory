/** The calculator: a floating panel over the board, used by the math pages and by any question page that asks for it (the rounding settings live on the course page, /learn/math). */
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { clampPos, defaultPos, DOCK_MARGIN, moveByKey, NO_INSET, readKeysHidden, readPos, writeKeysHidden, writePos, type Inset, type Pos } from '../lib/math-board/calcdock';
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
    const k = keyboardToCalc(e.key);
    if (!k || e.ctrlKey || e.metaKey || e.altKey) return;
    if ((e.target as HTMLElement).tagName === 'BUTTON' && (e.key === 'Enter' || e.key === ' ')) return;
    e.preventDefault();
    setCalc((c) => calcKey(c, k));
  };
  const disp = calcDisplay(calc);
  const keysId = useId();
  const panelRef = useRef<HTMLElement>(null);
  const posRef = useRef<Pos | null>(null);
  /** False until the student moves it (or a spot from this session is remembered): until then it sits at the default spot, so showing or hiding the keys keeps it resting on the dock. */
  const movedRef = useRef(readPos() !== null);
  const drag = useRef<{ id: number; sx: number; sy: number; from: Pos } | null>(null);
  const [keysHidden, setKeysHidden] = useState(readKeysHidden);

  /** On a phone the header is above the board and a solid tools dock is fixed along the bottom: the panel stays between them. Elsewhere nothing is reserved. */
  const insets = (): Inset => {
    const phoneFrom = getComputedStyle(document.documentElement).getPropertyValue('--breakpoint-mathphone').trim();
    if (!phoneFrom || !window.matchMedia(`(width < ${phoneFrom})`).matches) return NO_INSET;
    const root = panelRef.current?.closest('.mb-root');
    const dock = root?.querySelector<HTMLElement>('.mb-strip')?.getBoundingClientRect();
    const head = root?.querySelector<HTMLElement>('.mb-top');
    return { top: head ? Math.max(0, Math.round(head.getBoundingClientRect().bottom + window.scrollY - DOCK_MARGIN)) : 0, bottom: dock ? Math.max(0, window.innerHeight - dock.top) : 0 };
  };
  const measure = () => {
    const r = panelRef.current?.getBoundingClientRect();
    return { size: { w: r?.width ?? 0, h: r?.height ?? 0 }, vp: { w: window.innerWidth, h: window.innerHeight }, inset: insets() };
  };
  const place = useCallback((p: Pos) => {
    posRef.current = p;
    panelRef.current?.style.setProperty('--calc-x', `${p.x}px`);
    panelRef.current?.style.setProperty('--calc-y', `${p.y}px`);
  }, []);
  /** Keeps the panel whole inside the window: after it opens, when the window turns or resizes, and when the keys are hidden or shown. */
  const fit = useCallback(() => {
    const { size, vp, inset } = measure();
    const cur = movedRef.current ? (posRef.current ?? readPos()) : null;
    place(cur ? clampPos(cur, size, vp, DOCK_MARGIN, inset) : defaultPos(size, vp, inset));
  }, [place]);
  useLayoutEffect(() => { fit(); }, [fit, keysHidden]);
  useEffect(() => {
    window.addEventListener('resize', fit);
    return () => window.removeEventListener('resize', fit);
  }, [fit]);

  const toggleKeys = () => { const next = !keysHidden; writeKeysHidden(next); setKeysHidden(next); };
  const onGrabDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (e.button > 0 || !posRef.current) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { id: e.pointerId, sx: e.clientX, sy: e.clientY, from: posRef.current };
  };
  const onGrabMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    const { size, vp, inset } = measure();
    movedRef.current = true;
    place(clampPos({ x: d.from.x + e.clientX - d.sx, y: d.from.y + e.clientY - d.sy }, size, vp, DOCK_MARGIN, inset));
  };
  const onGrabEnd = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (drag.current?.id !== e.pointerId) return;
    drag.current = null;
    if (posRef.current) writePos(posRef.current);
  };
  const onGrabKey = (e: React.KeyboardEvent) => {
    if (!posRef.current) return;
    const { size, vp, inset } = measure();
    const next = moveByKey(posRef.current, e.key, e.shiftKey, size, vp, inset);
    if (!next) return;
    movedRef.current = true;
    e.preventDefault();
    e.stopPropagation();
    place(next);
    writePos(next);
  };

  return (
    <section ref={panelRef} className="mb-panel" data-p="calc" data-keys={keysHidden ? 'hidden' : 'shown'} aria-label="calculator" onKeyDown={onCalcKeys} data-testid="calc-panel">
      <div className="mb-panel-head">
        <button type="button" className="mb-grab" aria-label="calculator, move with arrow keys" data-testid="calc-grab"
          onPointerDown={onGrabDown} onPointerMove={onGrabMove} onPointerUp={onGrabEnd} onPointerCancel={onGrabEnd} onKeyDown={onGrabKey}>
          <svg className="mb-grip" width="14" height="14" viewBox="0 0 14 14" aria-hidden="true" focusable="false">
            <circle cx="4" cy="3" r="1.3" /><circle cx="10" cy="3" r="1.3" /><circle cx="4" cy="7" r="1.3" /><circle cx="10" cy="7" r="1.3" /><circle cx="4" cy="11" r="1.3" /><circle cx="10" cy="11" r="1.3" />
          </svg>
          <Lab>Calculator</Lab>
        </button>
        <button type="button" className="mb-calc-toggle" aria-expanded={!keysHidden} aria-controls={keysId} onClick={toggleKeys} data-testid="calc-keys-toggle">{keysHidden ? 'Show keys' : 'Hide keys'}</button>
        <IconButton icon="close" label="close the calculator" variant="bare" isize={18} onClick={onClose} />
      </div>
      <output className="mb-calc-screen" aria-live="polite">
        <span className="mb-calc-top">{disp.top}</span>
        <span className="mb-calc-main" data-testid="calc-main">{disp.main}</span>
      </output>
      <div id={keysId} className="mb-calc-body" hidden={keysHidden} data-testid="calc-body">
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
