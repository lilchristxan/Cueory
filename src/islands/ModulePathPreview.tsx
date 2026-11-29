import { useEffect, useRef, useState } from 'react';
import {
  STAGE_LABELS, STAGE_ORDER, initialState, step, view, type PreviewAction, type SampleModule,
} from './adaptive-learning/module-path-preview';

interface Props {
  module: SampleModule;
}

const control = 'min-h-11 min-w-11 rounded-md border border-control bg-page px-4 py-2 text-left text-ink';
const primary = 'min-h-11 min-w-11 rounded-md border border-ink bg-ink px-4 py-2 text-page';

/** A thin screen over module-path-preview.ts: it shows what `view` says and sends actions to `step`. */
export default function ModulePathPreview({ module: raw }: Props) {
  const module = raw;
  const [state, setState] = useState(initialState);
  const model = view(module, state);
  const heading = useRef<HTMLHeadingElement>(null);
  const stageIndex = STAGE_ORDER.indexOf(model.stage);
  const act = (action: PreviewAction) => setState((current) => step(module, current, action));

  // After every action keep the keyboard user at the top of what changed, so a removed button never drops focus.
  useEffect(() => {
    if (state.turns > 0) heading.current?.focus();
  }, [state.turns]);

  return (
    <div className="space-y-6" data-testid="module-path-preview">
      <p className="inline-block rounded-md border border-ink px-2 py-1 text-sm text-ink">sample</p>
      <h2 className="text-xl">{module.title}</h2>
      <p className="text-ink-soft">{module.note}</p>

      <nav aria-label="module stages">
        <ol className="flex flex-wrap gap-2">
          {STAGE_ORDER.map((stage, index) => {
            const status = index < stageIndex ? 'done' : index === stageIndex ? 'now' : 'later';
            return (
              <li
                key={stage}
                {...(status === 'now' ? { 'aria-current': 'step' as const } : {})}
                className={`rounded-md border px-2 py-1 text-sm ${status === 'now' ? 'border-ink text-ink' : 'border-line text-ink-soft'}`}
                data-testid={`stage-${stage}`}
              >
                {status === 'done' ? '✓ ' : status === 'now' ? '→ ' : ''}{STAGE_LABELS[stage]}
                <span className="sr-only">{status === 'done' ? ' (done)' : status === 'now' ? ' (current)' : ' (later)'}</span>
              </li>
            );
          })}
        </ol>
      </nav>

      <section aria-labelledby="mp-now" className="space-y-3 rounded-md border border-line bg-surface p-4">
        <h3 id="mp-now" ref={heading} tabIndex={-1} className="text-lg" data-testid="current-stage">
          stage: {model.stageLabel}
        </h3>
        <div aria-live="polite" className="space-y-1">
          <p data-testid="next-words">next: {model.next}</p>
          {model.lastWords && <p className="text-ink-soft" data-testid="last-words">{model.lastWords}</p>}
        </div>

        {model.actions.watched && <button type="button" className={control} onClick={() => act({ type: 'watched' })}>mark the sample video as watched</button>}
        {model.actions.read && <button type="button" className={control} onClick={() => act({ type: 'read' })}>mark the sample reading as read</button>}
        {model.inputDone.watched && model.stage === 'input' && <p className="text-ink-soft">✓ sample video watched</p>}
        {model.inputDone.read && model.stage === 'input' && <p className="text-ink-soft">✓ sample reading read</p>}

        {model.item && (
          <fieldset className="space-y-3" data-testid="sample-item">
            <legend className="text-ink">{model.item.prompt}</legend>
            <p className="text-sm text-ink-soft" data-testid="item-tags">
              concept: {module.concepts.find((c) => c.id === model.item!.concept)?.title} · thinking level: {model.item.level} · technique: {model.item.technique}
            </p>
            <div className="grid gap-2">
              {model.item.choices.map((choice, index) => (
                <button key={choice} type="button" className={control} data-testid="choice" onClick={() => act({ type: 'answer', right: index === model.item!.answer })}>
                  {choice}
                </button>
              ))}
            </div>
            <div className="flex flex-wrap gap-2">
              <button type="button" className={control} onClick={() => act({ type: 'answer', right: true })}>sample shortcut: count as right</button>
              <button type="button" className={control} onClick={() => act({ type: 'answer', right: false })}>sample shortcut: count as wrong</button>
            </div>
          </fieldset>
        )}

        {(model.actions.deeper || model.actions.exam) && (
          <div className="flex flex-wrap gap-2">
            {model.actions.deeper && <button type="button" className={control} onClick={() => act({ type: 'deeper' })}>go deeper first (optional)</button>}
            {model.actions.exam && <button type="button" className={primary} onClick={() => act({ type: 'exam' })}>take the sample exam</button>}
          </div>
        )}
        {model.stuck && <button type="button" className={primary} onClick={() => act({ type: 'restart' })}>start the sample over</button>}
      </section>

      <section aria-labelledby="mp-levels" className="space-y-2">
        <h3 id="mp-levels" className="text-lg">where each concept stands</h3>
        {model.concepts.map((concept) => (
          <div key={concept.id} className="overflow-x-auto">
            <table className="w-full text-left text-sm" data-testid={`levels-${concept.id}`}>
              <caption className="pb-1 text-left text-ink">{concept.title}</caption>
              <thead>
                <tr>{concept.levels.map((l) => <th key={l.level} scope="col" className="pr-3 font-normal text-ink-soft">{l.level}</th>)}</tr>
              </thead>
              <tbody>
                <tr>{concept.levels.map((l) => <td key={l.level} className="pr-3 text-ink">{l.status}</td>)}</tr>
              </tbody>
            </table>
          </div>
        ))}
        <p className="text-sm text-ink-soft" data-testid="to-strengthen">
          {model.toStrengthen.length > 0 ? `still to strengthen: ${model.toStrengthen.join(', ')}` : 'nothing left to strengthen at the practice-test levels'}
        </p>
      </section>

      <section aria-labelledby="mp-moments" className="space-y-2">
        <h3 id="mp-moments" className="text-lg">moments</h3>
        <p className="text-sm text-ink-soft">this set: {model.openSet.asked} answered so far</p>
        {model.moments.length === 0 ? <p className="text-ink-soft">none yet. a set is five answers in adaptive practice.</p> : (
          <ul className="list-disc space-y-1 pl-5" data-testid="moments">
            {model.moments.map((moment, index) => <li key={`${index}-${moment}`}>{moment}</li>)}
          </ul>
        )}
      </section>

      <button type="button" className={control} onClick={() => act({ type: 'restart' })}>start the sample over</button>
    </div>
  );
}
