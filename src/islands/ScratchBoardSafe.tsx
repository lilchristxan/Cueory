/** Is this safe? A chart, the MAR and the reference card; do the math, then choose: give, hold or call. */
import { useState } from 'react';
import { isChoiceSubmit, pickChoice, startChoices, strikeChoice, submitChoice, verdict, type ChoiceState } from '../lib/math-board/choices';
import { readScript } from '../lib/math-board/speech';
import type { SafeProblem } from '../lib/math-board/problems';
import ScratchBoard from './ScratchBoard';
import ChoiceList from './ScratchBoardChoices';
import { useChoiceShortcuts } from './QuestionParts';
import { Chip, Feedback, Icon, Lab } from './ScratchBoardParts';
import type { ActivityProps } from './mathnav';
import { useRecordChoice } from './mathadaptive';

export default function ScratchBoardSafe({ problem: p, nav, worked }: ActivityProps<SafeProblem>) {
  const [s, setS] = useState<ChoiceState>(() => (worked ? { pick: p.rightIndex, struck: [], submitted: true } : startChoices()));
  const [round, setRound] = useState(0); // a new case: the writing area starts empty
  useChoiceShortcuts(p.options.length, true, ({ kind, index }) => {
    setS(state => kind === 'cross' ? strikeChoice(state, index) : pickChoice(state, index));
  }, (event, target) => {
    if (!isChoiceSubmit(event, target)) return false;
    setS(submitChoice);
    return true;
  });
  useRecordChoice(nav, 'is-this-safe', p.id, s, p.rightIndex, p.options.length);
  const v = verdict(s, p.rightIndex);
  const done = s.submitted;
  const speech = readScript({ text: `${p.patient.name}. ${p.patient.cells.map((c) => `${c.k} ${c.v}`).join('. ')}. ${p.mar.med} ${p.mar.dose} ${p.mar.route} ${p.mar.freq}. ${p.reference}${p.referenceStrong}. What do you do?`, choices: p.options });
  const m = p.mar;

  return (
    <ScratchBoard
      activity="is-this-safe"
      {...nav}
      kicker={p.kicker}
      progress={p.progress}
      speech={speech}
      questionKey={`${p.id}:${round}`}
      primary={done ? { label: 'Next case', icon: 'arrow', onClick: () => { setRound((n) => n + 1); setS(startChoices()); } } : { label: 'Submit my decision (enter)', icon: 'check', onClick: () => setS((c) => submitChoice(c)) }}
    >
      <div className="mb-safe">
        <div>
          <div className="mb-chart">
            <div className="mb-chart-h"><strong>{p.patient.name}</strong><Chip>{p.patient.tag}</Chip></div>
            <dl className="mb-cells">
              {p.patient.cells.map((c) => (<div className="mb-cell" key={c.k}><dt><Lab>{c.k}</Lab></dt><dd>{c.v}</dd></div>))}
            </dl>
            <div className="mb-mar">
              <div className="mb-mar-h"><Lab tone="ink">{m.due}</Lab><Icon name="notes" size={16} /></div>
              <table>
                <thead><tr><th scope="col">Medication</th><th scope="col">Dose</th><th scope="col">Route</th><th scope="col">Frequency</th></tr></thead>
                <tbody><tr><td data-b="true">{m.med}</td><td data-b="true">{m.dose}</td><td>{m.route}</td><td>{m.freq}</td></tr></tbody>
              </table>
              <div className="mb-slots">
                {m.slots.map((sl) => (
                  <div className="mb-slot" key={sl.t} data-due={sl.due ? 'true' : undefined}><b>{sl.t}</b><small>{sl.due ? 'due now' : 'scheduled'}</small><i aria-hidden="true" /></div>
                ))}
              </div>
            </div>
            <div className="mb-ref"><Lab>Course reference card</Lab><p>{p.reference}<strong>{p.referenceStrong}</strong></p></div>
          </div>
        </div>
        <div>
          <Lab>Do the math first</Lab>
          <ol className="mb-mathsteps">
            {p.steps.map((st, i) => (
              <li className="mb-mstep" key={st.t}><span className="mb-badge" aria-hidden="true">{i + 1}</span><span>{st.t}</span><span>{st.m}</span></li>
            ))}
          </ol>
          <p className="mb-mnote">{p.mathNote}</p>
          <Lab>What do you do?</Lab>
          <ChoiceList tight choices={p.options} state={s} rightIndex={p.rightIndex} onPick={(i) => setS((c) => pickChoice(c, i))} onStrike={(i) => setS((c) => strikeChoice(c, i))} label="What do you do?" />
          {done ? (
            <div className="mb-mt-12">
              <Feedback tone={v === 'right' ? 'good' : 'bad'} testId="safe-feedback">
                <span>{v === 'right' ? '' : <strong>Not the safest call. </strong>}{p.why[0]}</span>
                {p.why[1] ? <span className="mb-whyline">{p.why[1]}</span> : null}
              </Feedback>
            </div>
          ) : null}
        </div>
      </div>
    </ScratchBoard>
  );
}
