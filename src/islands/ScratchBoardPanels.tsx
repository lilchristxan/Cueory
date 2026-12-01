/** The calculator and the rounding settings: floating panels over the board, used by the math pages and by any question page that asks for them. */
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { clampPos, defaultPos, moveByKey, readKeysHidden, readPos, writeKeysHidden, writePos, type Pos } from '../lib/math-board/calcdock';
import { CALC_KEYS, CALC_START, calcDisplay, calcKey, keyboardToCalc, type CalcState } from '../lib/math-board/calculator';
import { ROUNDING_ROWS, type RoundMode, type RoundUnit } from '../lib/math-board/rounding';
import type { RoundingApi } from './mathrounding';
import { IconButton, Icon, Lab } from './ScratchBoardParts';

export type Panel = 'calc' | 'set' | null;

/** The open panel, which of the two the top buttons toggle, and the calculator's own state. */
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
  const drag = useRef<{ id: number; sx: number; sy: number; from: Pos } | null>(null);
  const [keysHidden, setKeysHidden] = useState(readKeysHidden);

  const measure = () => {
    const r = panelRef.current?.getBoundingClientRect();
    return { size: { w: r?.width ?? 0, h: r?.height ?? 0 }, vp: { w: window.innerWidth, h: window.innerHeight } };
  };
  const place = useCallback((p: Pos) => {
    posRef.current = p;
    panelRef.current?.style.setProperty('--calc-x', `${p.x}px`);
    panelRef.current?.style.setProperty('--calc-y', `${p.y}px`);
  }, []);
  /** Keeps the panel whole inside the window: after it opens, when the window turns or resizes, and when the keys are hidden or shown. */
  const fit = useCallback(() => {
    const { size, vp } = measure();
    const cur = posRef.current ?? readPos();
    place(cur ? clampPos(cur, size, vp) : defaultPos(size, vp));
  }, [place]);
  useLayoutEffect(() => { fit(); }, [fit, keysHidden]);
  useEffect(() => {
    window.addEventListener('resize', fit);
    return () => window.removeEventListener('resize', fit);
  }, [fit]);

  const toggleKeys = () => setKeysHidden((h) => { writeKeysHidden(!h); return !h; });
  const onGrabDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (e.button > 0 || !posRef.current) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { id: e.pointerId, sx: e.clientX, sy: e.clientY, from: posRef.current };
  };
  const onGrabMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    const { size, vp } = measure();
    place(clampPos({ x: d.from.x + e.clientX - d.sx, y: d.from.y + e.clientY - d.sy }, size, vp));
  };
  const onGrabEnd = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (drag.current?.id !== e.pointerId) return;
    drag.current = null;
    if (posRef.current) writePos(posRef.current);
  };
  const onGrabKey = (e: React.KeyboardEvent) => {
    if (!posRef.current) return;
    const { size, vp } = measure();
    const next = moveByKey(posRef.current, e.key, e.shiftKey, size, vp);
    if (!next) return;
    e.preventDefault();
    e.stopPropagation();
    place(next);
    writePos(next);
  };

  return (
    <section ref={panelRef} className="mb-panel" data-p="calc" data-keys={keysHidden ? 'hidden' : 'shown'} aria-label="calculator" onKeyDown={onCalcKeys} data-testid="calc-panel">
      <div className="mb-panel-head">
        <button type="button" className="mb-grab" aria-label="calculator, move with arrow keys" title="drag to move" data-testid="calc-grab"
          onPointerDown={onGrabDown} onPointerMove={onGrabMove} onPointerUp={onGrabEnd} onPointerCancel={onGrabEnd} onKeyDown={onGrabKey}>
          <svg className="mb-grip" width="14" height="14" viewBox="0 0 14 14" aria-hidden="true" focusable="false">
            <circle cx="4" cy="3" r="1.3" /><circle cx="10" cy="3" r="1.3" /><circle cx="4" cy="7" r="1.3" /><circle cx="10" cy="7" r="1.3" /><circle cx="4" cy="11" r="1.3" /><circle cx="10" cy="11" r="1.3" />
          </svg>
          <Lab>calculator</Lab>
        </button>
        <button type="button" className="mb-calc-toggle" aria-expanded={!keysHidden} aria-controls={keysId} onClick={toggleKeys} data-testid="calc-keys-toggle">{keysHidden ? 'show keys' : 'hide keys'}</button>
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

export function RoundingPanel({ rounding, onClose }: { rounding: RoundingApi; onClose: () => void }) {
  return (
    <section className="mb-panel" data-p="set" aria-label="rounding settings" data-testid="rounding-panel">
      <div className="mb-panel-head"><Lab>rounding</Lab><IconButton icon="close" label="close rounding settings" variant="bare" isize={18} onClick={onClose} /></div>
      {ROUNDING_ROWS.map((row) => (
        <label className="mb-set-row" key={row.unit}>
          <span>{row.label}</span>
          <select className="mb-select" value={rounding.settings[row.unit]} onChange={(e) => rounding.set(row.unit as RoundUnit, e.target.value as RoundMode)} data-testid={`round-${row.unit}`}>
            {row.options.map((o) => (<option key={o.mode} value={o.mode}>{o.label}</option>))}
          </select>
        </label>
      ))}
      <p className="mb-note">set to this course&apos;s defaults. your instructor&apos;s rule wins.</p>
    </section>
  );
}
