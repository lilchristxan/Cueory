/** The calculator and the rounding settings: floating panels over the board, used by the math pages and by any question page that asks for them. */
import { useState } from 'react';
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
  return (
    <section className="mb-panel" data-p="calc" aria-label="calculator" onKeyDown={onCalcKeys} data-testid="calc-panel">
      <div className="mb-panel-head"><Lab>Calculator</Lab><IconButton icon="close" label="Close the calculator" variant="bare" isize={18} onClick={onClose} /></div>
      <output className="mb-calc-screen" aria-live="polite">
        <span className="mb-calc-top">{disp.top}</span>
        <span className="mb-calc-main" data-testid="calc-main">{disp.main}</span>
      </output>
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
      <p className="mb-note">Your setup still counts. The calculator only does the arithmetic.</p>
    </section>
  );
}

export function RoundingPanel({ rounding, onClose }: { rounding: RoundingApi; onClose: () => void }) {
  return (
    <section className="mb-panel" data-p="set" aria-label="Rounding settings" data-testid="rounding-panel">
      <div className="mb-panel-head"><Lab>Rounding</Lab><IconButton icon="close" label="Close rounding settings" variant="bare" isize={18} onClick={onClose} /></div>
      {ROUNDING_ROWS.map((row) => (
        <label className="mb-set-row" key={row.unit}>
          <span>{row.label}</span>
          <select className="mb-select" value={rounding.settings[row.unit]} onChange={(e) => rounding.set(row.unit as RoundUnit, e.target.value as RoundMode)} data-testid={`round-${row.unit}`}>
            {row.options.map((o) => (<option key={o.mode} value={o.mode}>{o.label}</option>))}
          </select>
        </label>
      ))}
      <p className="mb-note">Set to this course&apos;s defaults. Your instructor&apos;s rule wins.</p>
    </section>
  );
}
