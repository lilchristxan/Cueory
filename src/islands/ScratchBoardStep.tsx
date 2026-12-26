/** Step builder: set up a dimensional-analysis fraction from tiles, key in the answer, check it. */
import { useRef, useState } from 'react';
import { factorText, checkStep, unitLeft, unitsCancel, type Factor, type StepProblem, type StepVerdict } from '../lib/math-board/problems';
import { formatRounded } from '../lib/math-board/rounding';
import { readScript } from '../lib/math-board/speech';
import { plainText } from '../lib/math-board/rich';
import { calcKey, CALC_START, type CalcState } from '../lib/math-board/calculator';
import ScratchBoard from './ScratchBoard';
import { Art, Feedback, IconButton, Icon, LabelBox, OrderCard, Rich } from './ScratchBoardParts';
import { useRounding } from './mathrounding';
import type { ActivityProps } from './mathnav';
import { useRecordAnswer } from './mathadaptive';
import PretestOrder from './PretestOrder';

function Tile({ f, struckTop, struckBottom, placed }: { f: Factor; struckTop?: boolean; struckBottom?: boolean; placed?: boolean }) {
  const q = (v: Factor['n'], struck?: boolean) => (v.unit ? (<span>{v.value} {struck ? <s className="mb-strike">{v.unit}</s> : v.unit}</span>) : <span>{v.value}</span>);
  return (
    <span className="mb-tile" data-placed={placed ? 'true' : undefined}>
      {q(f.n, struckTop)}
      <span className="mb-tile-bar" aria-hidden="true" />
      {q(f.d, struckBottom)}
    </span>
  );
}

const WORKED_CALC: CalcState = ['5', '0', '0', '×', '5', '÷', '2', '5', '0', '='].reduce((s, k) => calcKey(s, k), CALC_START);

export default function ScratchBoardStep({ problem: p, nav, worked, wide }: ActivityProps<StepProblem>) {
  const rounding = useRounding();
  const [placed, setPlaced] = useState<string | null>(worked ? p.rightFactor : null);
  const answerRef = useRef<HTMLInputElement>(null);
  const unitRef = useRef<HTMLSelectElement>(null);
  const initialAnswer = worked ? formatRounded(p.result, rounding.settings[p.roundUnit]).replace(/\.0+$/, '') : '';
  const initialUnit = worked ? p.unit : '';
  const [verdict, setVerdict] = useState<StepVerdict>(worked ? 'right' : 'idle');
  const [methods, setMethods] = useState(false);
  const [round, setRound] = useState(0); // a new question: the writing area starts empty

  const placedFactor = p.tray.find((t) => t.id === placed)?.factor;
  const cancels = unitsCancel(p.given, placedFactor);
  const left = unitLeft(p.given, placedFactor);
  const edit = (fn: () => void) => { fn(); setVerdict('idle'); };
  const record = useRecordAnswer(nav, 'step-builder', p.id);
  const check = () => {
    // Read both fields directly so text or a unit picked before hydration counts too.
    const result = checkStep(p, { placedId: placed, typed: answerRef.current?.value ?? '', unit: unitRef.current?.value ?? '' }, rounding.settings);
    setVerdict(result);
    // Only a marked answer is evidence: a number-format prompt ('format') is not wrong, so it is not saved.
    if (result === 'right' || result === 'wrong') record(result === 'right');
  };
  const next = () => {
    if (answerRef.current) answerRef.current.value = '';
    if (unitRef.current) unitRef.current.value = '';
    setRound((n) => n + 1);
    setPlaced(null);
    setVerdict('idle');
  };
  const done = verdict === 'right';
  const speech = readScript({ text: p.order.map((r) => `${r.k}: ${r.v}`).join('. ') });

  const side = (
    <>
      <Art name="bottle" h={108} />
      <LabelBox label={p.label} />
    </>
  );

  return (
    <ScratchBoard
      activity="step-builder"
      {...nav}
      kicker={p.kicker}
      progress={p.progress}
      speech={speech}
      questionKey={`${p.id}:${round}`}
      startCalc={worked && wide ? WORKED_CALC : undefined}
      primary={done ? { label: 'Next question', icon: 'arrow', onClick: next } : { label: 'Check my answer', icon: 'check', onClick: check }}
      extraActions={<IconButton icon="methods" label="Show the other two methods" variant="bare" pressed={methods} onClick={() => setMethods((v) => !v)} testId="methods" />}
    >
      {nav.pretest && p.chart ? <PretestOrder chart={p.chart} label={p.drugLabel} rows={p.order} /> : <OrderCard rows={p.order} side={side} />}
      <div className="mb-bench" data-oneline="true" data-testid="step-bench">
        <Tile f={p.given} struckTop={cancels} />
        <span className="mb-op" aria-hidden="true">×</span>
        {placedFactor ? (
          <Tile f={placedFactor} placed struckBottom={cancels} />
        ) : (
          <span className="mb-tile" data-empty="true" data-testid="step-empty">Pick a fraction</span>
        )}
        <span className="mb-op" aria-hidden="true">=</span>
        <input
          ref={answerRef}
          className="mb-answer"
          aria-label="Your answer"
          inputMode="decimal"
          autoComplete="off"
          defaultValue={initialAnswer}
          data-ok={verdict === 'right' ? 'true' : verdict === 'wrong' ? 'false' : undefined}
          onChange={() => setVerdict('idle')}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); if (done) next(); else check(); } }}
          data-testid="step-answer"
        />
        <select ref={unitRef} className="mb-unitsel" aria-label="Unit" defaultValue={initialUnit} onChange={() => setVerdict('idle')} data-testid="step-unit">
          <option value="">Unit</option>
          {p.units.map((u) => (<option key={u} value={u}>{u}</option>))}
        </select>
      </div>
      {cancels && left ? (
        <p className="mb-tag-ok mb-mt-10" data-testid="step-cancel"><Icon name="check" size={16} sw={2.4} />{p.given.n.unit} cancels, {left} is left</p>
      ) : null}
      <div className="mb-tray" role="group" aria-label="Fractions to place">
        {p.tray.map((t) => {
          const on = placed === t.id;
          return (
            <button key={t.id} type="button" className="mb-trayblk" aria-pressed={on} onClick={() => edit(() => setPlaced(on ? null : t.id))} data-testid={`tray-${t.id}`}>
              {on ? <Icon name="check" size={16} sw={2.2} /> : null}
              {factorText(t.factor)}
              {on ? <small>Placed</small> : null}
            </button>
          );
        })}
      </div>
      {verdict === 'right' ? <div className="mb-mt-16"><Feedback tone="good" testId="step-feedback"><Rich text={p.feedRight} /></Feedback></div> : null}
      {verdict === 'format' ? <div className="mb-mt-16"><Feedback tone="info" testId="step-format">Check the number format: use a period for decimals, and a comma only for thousands (1,000).</Feedback></div> : null}
      {verdict === 'wrong' ? <div className="mb-mt-16"><Feedback tone="bad" testId="step-feedback"><Rich text={p.feedWrong} /></Feedback></div> : null}
      {methods ? (
        <dl className="mb-methods" data-testid="step-methods">
          {p.methods.map((m) => (<div key={m.name}><dt>{m.name}</dt><dd>{plainText(m.line)}</dd></div>))}
        </dl>
      ) : null}
    </ScratchBoard>
  );
}
