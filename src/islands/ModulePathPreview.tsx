import { useEffect, useRef, useState } from 'react';
import type { Walkthrough } from './adaptive-learning/module-path-walkthrough';

interface Props {
  walkthrough: Walkthrough;
}

const STAGES = [
  ['input', 'input'], ['practice', 'practice'], ['diagnostic', 'diagnostic'], ['adaptive', 'Adaptive practice'],
  ['ready', 'ready'], ['deeper', 'Going deeper'], ['exam', 'exam'], ['complete', 'complete'],
] as const;

const control = 'min-h-11 min-w-11 rounded-md border border-control bg-page px-4 py-2 text-left text-ink disabled:opacity-60';
const primary = 'min-h-11 min-w-11 rounded-md border border-ink bg-ink px-4 py-2 text-page disabled:opacity-60';

/** A thin screen over the frames the build made: it only steps back and forth, so it holds no learning rules. */
export default function ModulePathPreview({ walkthrough }: Props) {
  const { frames, conceptTitles } = walkthrough;
  const [index, setIndex] = useState(0);
  const heading = useRef<HTMLHeadingElement>(null);
  const frame = frames[index]!;
  const model = frame.view;
  const stageIndex = STAGES.findIndex(([stage]) => stage === model.stage);
  const last = index === frames.length - 1;

  // Pressing next keeps focus on next, so a keyboard user can keep pressing it. Focus only moves to the heading when the
  // control that was pressed is about to be disabled (next on the last step, back or start over on the first).
  const moveFocus = useRef(false);
  useEffect(() => {
    if (!moveFocus.current) return;
    moveFocus.current = false;
    heading.current?.focus();
  }, [index]);
  const goTo = (target: number, refocus: boolean) => {
    moveFocus.current = refocus;
    setIndex(target);
  };

  return (
    <div className="space-y-6" data-testid="module-path-preview">
      <p className="inline-block rounded-md border border-ink px-2 py-1 text-sm text-ink">Sample</p>
      <h2 className="text-xl">{walkthrough.title}</h2>
      <p className="text-ink-soft">{walkthrough.note}</p>

      <nav aria-label="Module stages">
        <ol className="flex flex-wrap gap-2">
          {STAGES.map(([stage, label], i) => {
            const status = model.skipped.includes(stage) ? 'skipped' : i < stageIndex ? 'done' : i === stageIndex ? 'now' : 'later';
            return (
              <li
                key={stage}
                {...(status === 'now' ? { 'aria-current': 'step' as const } : {})}
                className={`rounded-md border px-2 py-1 text-sm ${status === 'now' ? 'border-ink text-ink' : 'border-line text-ink-soft'}`}
                data-testid={`stage-${stage}`}
              >
                {status === 'done' ? '✓ ' : status === 'now' ? '→ ' : status === 'skipped' ? '– ' : ''}{label}
                <span className="sr-only">{status === 'done' ? ' (done)' : status === 'now' ? ' (current)' : status === 'skipped' ? ' (skipped)' : ' (later)'}</span>
              </li>
            );
          })}
        </ol>
      </nav>

      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className={control} disabled={index === 0} onClick={() => goTo(index - 1, index - 1 === 0)}>Back</button>
        <button type="button" className={primary} disabled={last} onClick={() => goTo(index + 1, index + 1 === frames.length - 1)}>Next</button>
        <button type="button" className={control} disabled={index === 0} onClick={() => goTo(0, true)}>Start over</button>
        <p className="text-sm text-ink-soft" data-testid="position">Step {index + 1} of {frames.length}</p>
        <p role="status" className="sr-only" data-testid="step-announcement">
          Step {index + 1} of {frames.length}, stage {model.stageLabel}. {frame.did}
        </p>
      </div>

      <section aria-labelledby="mp-now" className="space-y-3 rounded-md border border-line bg-surface p-4">
        <h3 id="mp-now" ref={heading} tabIndex={-1} className="text-lg" data-testid="current-stage">
          Stage: {model.stageLabel}
        </h3>
        <div aria-live="polite" className="space-y-1">
          <p data-testid="did">{frame.did}</p>
          <p data-testid="next-words">Next: {model.next}</p>
          {model.lastWords && <p className="text-ink-soft" data-testid="last-words">{model.lastWords}</p>}
        </div>

        {model.item && (
          <div className="space-y-2" data-testid="sample-item">
            <p className="text-ink">{model.item.prompt}</p>
            <p className="text-sm text-ink-soft" data-testid="item-tags">
              Concept: {conceptTitles[model.item.concept]} · thinking level: {model.item.level} · technique: {model.item.technique}
            </p>
            <ul className="list-disc space-y-1 pl-5">
              {model.item.choices.map((choice) => <li key={choice}>{choice}</li>)}
            </ul>
          </div>
        )}
        {model.stuck && <p className="text-ink-soft">The sample ran out of items here.</p>}
      </section>

      <section aria-labelledby="mp-levels" className="space-y-2">
        <h3 id="mp-levels" className="text-lg">Where each concept stands</h3>
        {model.concepts.map((concept) => (
          <div key={concept.id}>
            <h4 className="text-ink">{concept.title}</h4>
            <ul className="flex flex-wrap gap-x-4 gap-y-1 text-sm" data-testid={`levels-${concept.id}`}>
              {concept.levels.map((l) => (
                <li key={l.level}><span className="text-ink-soft">{l.level}:</span> <span className="text-ink">{l.status}</span></li>
              ))}
            </ul>
          </div>
        ))}
        <p className="text-sm text-ink-soft" data-testid="to-strengthen">
          {model.toStrengthen.length > 0 ? `Still to strengthen: ${model.toStrengthen.join(', ')}` : 'nothing left to strengthen at the practice-test levels'}
        </p>
      </section>

      <section aria-labelledby="mp-moments" className="space-y-2">
        <h3 id="mp-moments" className="text-lg">Moments</h3>
        <p className="text-sm text-ink-soft">This set: {model.openSet.asked} answered so far</p>
        {model.moments.length === 0 ? <p className="text-ink-soft">None yet. A set is five answers in adaptive practice.</p> : (
          <ul className="list-disc space-y-1 pl-5" data-testid="moments">
            {model.moments.map((moment, i) => <li key={`${i}-${moment}`}>{moment}</li>)}
          </ul>
        )}
      </section>
    </div>
  );
}
