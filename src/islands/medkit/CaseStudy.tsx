/**
 * A medication case study, one step per screen, on the same scratch board as the other nursing math questions. The
 * rights tracker and the chart sit above the step; Back, Check and Next sit in the box's action row. A wrong answer
 * never advances and never locks: the student changes it and checks again. No timers, no network, no storage.
 */
import { useEffect, useReducer, useRef, useState } from 'react';
import { caseReducer, currentStep, firstTryCount, initialCase, rightsDone } from '../../lib/medkit/casestudy';
import { answerFor, EMPTY_UI, endLine, feedOpener, firstTryLine, nextName, trackerItems, type StepUi } from '../../lib/medkit/caseui';
import type { CaseStudyData, DrugLabelData, PatientBand, RightId, StepAnswer } from '../../lib/medkit/types';
import ScratchBoard from '../ScratchBoard';
import { Feedback, Icon, IconButton, Rich } from '../ScratchBoardParts';
import type { ActivityNav } from '../mathnav';
import { StepBody } from './CaseSteps';
import { OrderSheet } from './OrderSheet';

export interface CaseStudyProps {
  study: CaseStudyData;
  labels: DrugLabelData[];
  patients: PatientBand[];
  rights: Array<{ id: RightId; name: string }>;
  nav: ActivityNav;
  nextHref?: string;
}

/** Wider than a phone (the pictures can be bigger). False on the server and on the first paint. */
function useWide(): boolean {
  const [wide, setWide] = useState(false);
  useEffect(() => {
    const on = () => setWide(window.innerWidth >= 640); // the mathphone breakpoint (tokens.css), 40 rem at the default text size
    on();
    window.addEventListener('resize', on);
    return () => window.removeEventListener('resize', on);
  }, []);
  return wide;
}

export default function CaseStudy({ study, labels, patients, rights, nav, nextHref }: CaseStudyProps) {
  const [state, dispatch] = useReducer((s: ReturnType<typeof initialCase>, a: Parameters<typeof caseReducer>[1]) => caseReducer(s, a, study), study, initialCase);
  const [uis, setUis] = useState<Record<string, StepUi>>({});
  const [checkedId, setCheckedId] = useState<string | null>(null); // the step whose latest answer was checked and not changed since
  const [round, setRound] = useState(0);
  const [chartOpen, setChartOpen] = useState(false);
  const wide = useWide();
  const headRef = useRef<HTMLHeadingElement>(null);
  const nextRef = useRef<HTMLDivElement>(null);
  const doneRef = useRef<HTMLHeadingElement>(null);
  const moved = useRef(false);

  const step = state.done ? null : currentStep(state, study);
  const total = study.steps.length;
  const ui = step ? uis[step.id] ?? EMPTY_UI : EMPTY_UI;
  const result = step ? state.results[step.id] : undefined;
  const right = Boolean(result?.right);
  const showFeed = Boolean(step && result && (right || checkedId === step.id));
  const answer = step ? answerFor(step, ui) : null;
  const patient = patients.find((p) => p.id === study.patient) ?? patients[0];
  const patientMissing = !patient;

  const set = (patch: Partial<StepUi>) => {
    if (!step || right) return;
    setUis((u) => ({ ...u, [step.id]: { ...(u[step.id] ?? EMPTY_UI), ...patch } }));
    setCheckedId(null);
  };
  const hand = (a: StepAnswer | null) => {
    if (!step || !a || right) return;
    dispatch({ type: 'answer', answer: a });
    setCheckedId(step.id);
  };
  const check = () => hand(answer);
  const next = () => { setCheckedId(null); dispatch({ type: 'next' }); };
  const back = () => { setCheckedId(null); dispatch({ type: 'back' }); };
  const restart = () => { setUis({}); setCheckedId(null); setRound((n) => n + 1); dispatch({ type: 'restart' }); };

  // A new step (or the end screen): focus its heading, but not on first load.
  useEffect(() => {
    if (!moved.current) { moved.current = true; return; }
    (state.done ? doneRef.current : headRef.current)?.focus();
  }, [state.index, state.done, round]);
  // A right answer: focus moves to Next.
  useEffect(() => {
    if (right && checkedId === step?.id) nextRef.current?.querySelector<HTMLElement>('button')?.focus();
  }, [right, checkedId, step?.id]);

  // Enter checks the chosen answer, except on a button, link or text field (a card that was just picked handles its own Enter).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Enter' || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
      const t = e.target as HTMLElement | null;
      const tag = (t?.tagName ?? '').toUpperCase();
      if (tag === 'BUTTON' || tag === 'A' || tag === 'SELECT' || tag === 'TEXTAREA') return;
      if (tag === 'INPUT' && t?.getAttribute('type') !== 'range') return;
      if (!answer || right) return;
      e.preventDefault();
      check();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  });

  const done = rightsDone(state, study);
  const items = trackerItems(rights, done, step?.right ?? null);
  const speech = step ? `${step.title}. ${step.prompt}` : endLine(study);

  return (
    <ScratchBoard
      activity="measure-it"
      {...nav}
      kicker={study.title}
      progress={state.done ? undefined : { word: 'Step', n: state.index + 1, total }}
      speech={speech}
      questionKey={`${study.id}:${round}:${state.done ? 'done' : state.index}`}
      primary={{ label: 'Check', icon: 'check', onClick: check }}
      afterPrimary={step ? (
        <span className="mk-case-actions">
          <IconButton icon="back" label="Back" onClick={back} disabled={state.index === 0} testId="case-back" />
          <span className="mk-case-check"><IconButton icon="check" label="Check" variant="solid" isize={22} onClick={check} disabled={!answer || right} testId="case-check" /></span>
          {right ? <span ref={nextRef} className="mk-case-next"><IconButton icon="arrow" label={nextName(state.index, total)} variant="solid" isize={22} onClick={next} testId="case-next" /></span> : null}
        </span>
      ) : null}
    >
      <div className="mk-case" data-testid="case-study" data-case-id={study.id}>
        <ol className="mk-case-rights" aria-label="Rights" data-testid="case-rights">
          {items.map((r) => (
            <li key={r.id} className="mk-case-right" data-testid={`case-right-${r.id}`} data-done={r.done ? 'true' : 'false'} aria-current={r.current ? 'step' : undefined}>
              <span className="mk-case-right-tick" aria-hidden="true">{r.done ? <Icon name="check" size={12} sw={3} /> : null}</span>
              {r.name}
              {r.done ? <span className="mb-sr-only"> done</span> : null}
            </li>
          ))}
        </ol>

        <div className="mk-case-main">
          <div className="mk-case-chart">
            <button type="button" className="mk-case-chart-toggle" aria-expanded={chartOpen} aria-controls={`${study.id}-chart`} onClick={() => setChartOpen((o) => !o)} data-testid="case-chart-toggle">
              <Icon name="notes" size={18} />
              <span>Chart</span>
              <span className="mk-case-chev" aria-hidden="true" data-open={chartOpen ? 'true' : 'false'}><Icon name="back" size={16} /></span>
            </button>
            <div id={`${study.id}-chart`} className="mk-case-sheet" data-open={chartOpen ? 'true' : 'false'}>
              {patientMissing ? null : <OrderSheet order={study.order} patient={patient} now={study.now} />}
            </div>
          </div>

          {step ? (
            <section className="mk-case-step" data-testid="case-step" data-kind={step.kind} data-step-id={step.id} aria-labelledby={`${study.id}-${step.id}-h`}>
              <h2 id={`${study.id}-${step.id}-h`} className="mk-case-title" tabIndex={-1} ref={headRef} data-testid="case-step-title">{step.title}</h2>
              <p className="mk-case-prompt">{step.prompt}</p>
              <StepBody key={`${round}:${step.id}`} step={step} labels={labels} patients={patients} ui={ui} set={set} onHold={() => hand({ kind: 'count-tablets', hold: true })} wide={wide} locked={right} />
              <div className="mk-case-feed" aria-live="polite">
                {showFeed && step ? (
                  <div data-testid="case-feedback" data-tone={right ? 'good' : 'bad'}>
                    <Feedback tone={right ? 'good' : 'bad'}>
                      <strong>{feedOpener(right)}</strong> <Rich text={right ? step.feedRight : step.feedWrong} />
                    </Feedback>
                  </div>
                ) : null}
              </div>
            </section>
          ) : (
            <section className="mk-case-done" data-testid="case-done" aria-labelledby={`${study.id}-done-h`}>
              <h2 id={`${study.id}-done-h`} className="mk-case-title" tabIndex={-1} ref={doneRef}>{endLine(study)}</h2>
              <p className="mk-case-prompt">{firstTryLine(firstTryCount(state), total)}</p>
              <div className="mk-case-done-row">
                <IconButton icon="undo" label="Restart" onClick={restart} testId="case-restart" />
                {nextHref ? <a className="mk-case-btn" href={nextHref} data-testid="case-next-case">Next case <Icon name="arrow" size={18} /></a> : null}
              </div>
            </section>
          )}
        </div>
      </div>
    </ScratchBoard>
  );
}
