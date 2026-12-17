import { useId, useState } from 'react';
import type { UnitStatus } from './adaptive-learning/course-guide.ts';
import { SCENARIOS, type PreviewView, type ScenarioId, type UnitView } from './adaptive-learning/course-map-preview.ts';

// The page builds every scenario's view on the server (the engine never ships to the browser); this island only switches.
interface Props { views: Record<ScenarioId, PreviewView> }

const sentenceCase = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** One outline icon set, drawn once: the shape carries the meaning and the button's accessible name repeats it. */
function Icon({ children, className = 'size-6' }: { children: React.ReactNode; className?: string }) {
  return <svg aria-hidden="true" focusable="false" viewBox="0 0 24 24" className={`${className} shrink-0`} fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">{children}</svg>;
}
const PlayIcon = () => <Icon><path d="M8 5l11 7-11 7Z" /></Icon>;
const ReviewIcon = () => <Icon><path d="M20 12a8 8 0 1 1-2.5-5.8" /><path d="M20 4v5h-5" /></Icon>;
const ChevronIcon = ({ open }: { open: boolean }) => <Icon className={`size-6 ${open ? 'rotate-180' : ''}`}><path d="M6 9l6 6 6-6" /></Icon>;

/** Shape repeats the status word; colour is never the only signal. */
function StatusMark({ status }: { status: UnitStatus }) {
  return <svg role="img" aria-label={status} focusable="false" viewBox="0 0 24 24" className="size-6 shrink-0 text-ink" fill="none" stroke="currentColor" strokeWidth={2} data-status-icon={status}>
    {status === 'complete' ? <path d="M5 12l4 4L19 6" /> : <>
      <circle cx={12} cy={12} r={8} strokeDasharray={status === 'coming soon' ? '3 3' : undefined} />
      {status === 'in progress' && <path d="M12 4a8 8 0 0 1 0 16Z" fill="currentColor" stroke="none" />}
    </>}
  </svg>;
}

function UnitTopics({ unit }: { unit: UnitView }) {
  return <div className="space-y-4">
    {unit.topics.map((topic) => <section key={topic.id} aria-label={topic.title}>
      <h4 className="font-medium">{topic.title}</h4>
      <ul className="mt-2 list-disc space-y-1 pl-5">
        {topic.lessons.map((lesson) => <li key={lesson.id} className="text-sm" data-testid="lesson">
          <div className="flex flex-wrap justify-between gap-x-3">
            <span className="min-w-0 break-words">{lesson.title}</span>
            {(lesson.state !== 'not started' && lesson.state !== 'coming soon') || lesson.reviewDue
              ? <span className="font-medium">{[lesson.state !== 'not started' && lesson.state !== 'coming soon' ? sentenceCase(lesson.word) : '', lesson.reviewDue ? 'Review due' : ''].filter(Boolean).join(', ')}</span>
              : null}
          </div>
        </li>)}
      </ul>
    </section>)}
  </div>;
}

export default function CourseMapPreview({ views }: Props) {
  const [scenario, setScenario] = useState<ScenarioId>('start');
  const [showOthers, setShowOthers] = useState(false);
  const othersId = useId();
  const view = views[scenario];

  // The current unit holds the next lesson; with nothing left to do, fall back to the first unit.
  const currentIndex = Math.max(0, view.units.findIndex((unit) => unit.topics.some((topic) => topic.lessons.some((lesson) => lesson.id === view.next?.lesson))));
  const current = view.units[currentIndex]!;
  const others = view.units.filter((_, index) => index !== currentIndex);
  const NextIcon = view.next?.kind === 'review' ? ReviewIcon : PlayIcon;

  return <div className="min-w-0 max-w-full text-ink" data-testid="course-map-preview">
    <div role="group" aria-label="Sample scenario" className="flex flex-wrap gap-2">
      {SCENARIOS.map((entry) => <button
        type="button" key={entry.id} aria-pressed={scenario === entry.id} data-scenario={entry.id}
        className={`min-h-11 min-w-11 rounded-md border px-4 py-2 text-ink ${scenario === entry.id ? 'border-ink bg-surface font-medium underline decoration-2 underline-offset-4' : 'border-control bg-page'}`}
        onClick={() => setScenario(entry.id)}
      >{sentenceCase(entry.label)}</button>)}
    </div>

    <section aria-labelledby="next-heading" className="mt-6 rounded-md border-2 border-ink bg-surface p-5" data-testid="next-card">
      <h2 id="next-heading" className="text-sm font-medium text-ink-soft">Next for you</h2>
      {view.next ? <div className="mt-2 flex items-center justify-between gap-3">
        <p className="min-w-0 break-words text-xl font-bold" data-testid="next-title">{view.next.title}</p>
        <button type="button" data-testid="next-action" aria-label={`${sentenceCase(view.next.kind)}: ${view.next.title}`}
          className="flex size-11 shrink-0 items-center justify-center rounded-pill border-2 border-ink text-ink">
          <NextIcon />
        </button>
      </div> : <p className="mt-2">All open lessons are complete.</p>}
    </section>

    <h2 className="mt-8 text-xl font-bold">Units</h2>
    <div className="mt-4 min-w-0" data-testid="unit-path">
      <UnitRow unit={current} open />
      {others.length > 0 && <>
        <button type="button" aria-expanded={showOthers} aria-controls={othersId} aria-label="Other units"
          className="flex min-h-11 w-full items-center justify-center rounded-md border border-line text-ink"
          onClick={() => setShowOthers((value) => !value)}>
          <ChevronIcon open={showOthers} />
        </button>
        <div id={othersId} hidden={!showOthers} className="mt-4 space-y-4">
          {others.map((unit) => <UnitRow key={unit.id} unit={unit} />)}
        </div>
      </>}
    </div>
  </div>;
}

function UnitRow({ unit, open = false }: { unit: UnitView; open?: boolean }) {
  const heading = <>
    <StatusMark status={unit.status} />
    <span className="min-w-0 flex-1 break-words font-medium">Unit {unit.number}: {unit.title}</span>
  </>;
  return <div className="mb-4 min-w-0" data-testid="unit">
    {open ? <div className="min-w-0 rounded-md border border-line">
      <h3 className="flex min-h-11 items-center gap-3 p-3">{heading}</h3>
      <div className="border-t border-line p-3"><UnitTopics unit={unit} /></div>
    </div> : <details className="group min-w-0 rounded-md border border-line">
      <summary className="flex min-h-11 cursor-pointer items-center gap-3 p-3">
        {heading}
        <span className="group-open:rotate-180"><Icon><path d="M6 9l6 6 6-6" /></Icon></span>
      </summary>
      <div className="border-t border-line p-3"><UnitTopics unit={unit} /></div>
    </details>}
  </div>;
}
