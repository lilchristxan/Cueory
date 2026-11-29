import { useState } from 'react';
import type { UnitStatus } from './adaptive-learning/course-guide.ts';
import { SCENARIOS, type PreviewView, type ScenarioId } from './adaptive-learning/course-map-preview.ts';

// The page builds every scenario's view on the server (the engine never ships to the browser); this island only switches.
interface Props { views: Record<ScenarioId, PreviewView> }

/** Shape repeats the status word; colour is never the only signal. */
function StatusMark({ status }: { status: UnitStatus }) {
  return <svg aria-hidden="true" focusable="false" viewBox="0 0 24 24" className="size-6 shrink-0 text-ink" fill="none" stroke="currentColor" strokeWidth={2} data-status-icon={status}>
    {status === 'complete' ? <path d="M5 12l4 4L19 6" /> : <>
      <circle cx={12} cy={12} r={8} strokeDasharray={status === 'coming soon' ? '3 3' : undefined} />
      {status === 'in progress' && <path d="M12 4a8 8 0 0 1 0 16Z" fill="currentColor" stroke="none" />}
    </>}
  </svg>;
}

export default function CourseMapPreview({ views }: Props) {
  const [scenario, setScenario] = useState<ScenarioId>('start');
  const view = views[scenario];
  return <div className="min-w-0 max-w-full text-ink" data-testid="course-map-preview">
    <div role="group" aria-label="sample scenario" className="flex flex-wrap gap-2">
      {SCENARIOS.map((entry) => <button
        type="button" key={entry.id} aria-pressed={scenario === entry.id} data-scenario={entry.id}
        className={`min-h-11 min-w-11 rounded-md border px-4 py-2 text-ink ${scenario === entry.id ? 'border-ink bg-surface font-medium underline decoration-2 underline-offset-4' : 'border-control bg-page'}`}
        onClick={() => setScenario(entry.id)}
      >{entry.label}</button>)}
    </div>
    <p className="mt-3 text-sm text-ink-soft" data-testid="open-note">sample: these lessons are treated as open for this preview</p>

    <section aria-labelledby="next-heading" className="mt-6 rounded-md border-2 border-ink bg-surface p-5" data-testid="next-card">
      <h2 id="next-heading" className="text-sm font-medium text-ink-soft">next for you</h2>
      {view.next ? <>
        <p className="mt-2 text-xl font-bold" data-testid="next-title">{view.next.title}</p>
        <p className="mt-1 text-sm font-medium" data-testid="next-kind">{view.next.kind}</p>
        <p className="mt-2" data-testid="next-reason">{view.next.reason}</p>
      </> : <p className="mt-2">every open lesson is complete.</p>}
      {view.alternatives.length > 0 && <>
        <h3 className="mt-4 text-sm font-medium">or start any of these</h3>
        <ul className="mt-2 list-disc pl-6" data-testid="alternatives">
          {view.alternatives.map((entry) => <li key={entry.lesson}>{entry.title}</li>)}
        </ul>
      </>}
      <p className="mt-4 text-sm text-ink-soft">the order is a recommendation — nothing is locked</p>
    </section>

    <h2 className="mt-8 text-xl font-bold">the path, unit by unit</h2>
    <ol className="mt-4 min-w-0 border-l-2 border-line pl-4" aria-label="med-surg i units" data-testid="unit-path">
      {view.units.map((unit) => <li key={unit.id} className="relative min-w-0 pb-4" data-testid="unit">
        <details className="min-w-0 rounded-md border border-line">
          <summary className="flex min-h-11 cursor-pointer items-center gap-3 p-3">
            <span className="flex size-11 shrink-0 items-center justify-center rounded-pill border-2 border-ink font-bold" aria-hidden="true">{unit.number}</span>
            <span className="min-w-0 flex-1 break-words">
              <span className="block font-medium">unit {unit.number}: {unit.title}</span>
              <span className="block text-sm text-ink-soft">{unit.lessonCount} lessons · {unit.openCount} open · <span data-testid="unit-status">{unit.status}</span></span>
            </span>
            <StatusMark status={unit.status} />
          </summary>
          <div className="space-y-4 border-t border-line p-3">
            {unit.topics.map((topic) => <section key={topic.id} aria-label={topic.title}>
              <h3 className="font-medium">{topic.title}</h3>
              <ul className="mt-2 space-y-1">
                {topic.lessons.map((lesson) => <li key={lesson.id} className="flex flex-wrap justify-between gap-x-3 text-sm" data-testid="lesson">
                  <span className="min-w-0 break-words">{lesson.title}</span>
                  <span className="font-medium">{lesson.word}{lesson.reviewDue ? ' · review due' : ''}</span>
                </li>)}
              </ul>
            </section>)}
          </div>
        </details>
      </li>)}
    </ol>
  </div>;
}
