import { useEffect, useMemo, useRef, useState } from 'react';
import { buildPlan, eventsFor, groupResults, historyFrom, learnNote, availability, scorePlan,
  type History, type PretestItem, type PretestTopic } from './adaptive-learning/level-pretest';
import { answeredCount, newSeed, nextQuestion, restoreSitting, savedSeed, toDraft, type Sitting } from './adaptive-learning/level-pretest-run';
import { clearResume, readResume, saveResume } from '../scripts/resume';
import { browserStorage } from '../scripts/storage';
import { capEvents, readAdaptive, saveAdaptive } from '../scripts/adaptivestore';
import { LockdownButton, LockdownExits, LockdownOverlay, useLockdown } from './Lockdown';
import { localClock, unitMasteryPercent } from '../scripts/unitmastery';

/** One question as the labeled sample serves it. Real questions will arrive through the permission-checked question path instead. */
interface SampleQuestion extends PretestItem { prompt: string; choices: string[]; answer: number }
interface SampleUnit {
  id: string; title: string; course: string; href: string;
  topics: (PretestTopic & { lessons: string[] })[];
}
interface Loaded { unit: SampleUnit; items: SampleQuestion[] }

const primary = 'press inline-flex min-h-(--tap-min) min-w-(--tap-min) items-center justify-center rounded-pill bg-button px-6 py-3 text-on-button hover:bg-button-hover focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-60';
const secondary = 'press inline-flex min-h-(--tap-min) min-w-(--tap-min) items-center justify-center rounded-pill border border-control px-6 py-3 text-ink focus-visible:outline-2 focus-visible:outline-offset-2';
const PAGE = '/preview/pre-test';
const lockButton = 'press inline-flex size-(--tap-min) shrink-0 items-center justify-center rounded-pill border border-line text-ink focus-visible:outline-2 focus-visible:outline-offset-2 aria-pressed:bg-surface';

type View = { kind: 'idle' } | { kind: 'running' } | { kind: 'stopped' } | { kind: 'results' };

export default function PretestSession({ src }: { src: string }) {
  const [data, setData] = useState<Loaded | 'failed' | undefined>();
  useEffect(() => {
    let off = false;
    fetch(src, { credentials: 'same-origin' })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error('unavailable'))))
      .then((json: Loaded) => { if (!off) setData(json); })
      .catch(() => { if (!off) setData('failed'); });
    return () => { off = true; };
  }, [src]);
  if (!data) return <p role="status" className="text-sm text-ink-soft">loading the sample pre-test…</p>;
  if (data === 'failed') return <p role="alert">The sample pre-test could not be loaded. Reload the page to try again.</p>;
  return <Body data={data} />;
}

function Body({ data }: { data: Loaded }) {
  const { unit, items } = data;
  const thin = typeof location !== 'undefined' && new URLSearchParams(location.search).get('sample') === 'thin';
  const pool = useMemo(() => (thin ? items.filter((item) => item.topic === unit.topics[0]?.id) : items), [items, unit, thin]);
  const byId = useMemo(() => new Map(pool.map((item) => [item.id, item])), [pool]);
  const topicOf = (lesson: string) => unit.topics.find((topic) => topic.lessons.includes(lesson))?.id;
  const avail = useMemo(() => availability(unit.topics, pool), [unit, pool]);

  const [seed, setSeed] = useState<string>();
  const [sitting, setSitting] = useState<Sitting>({ answers: {}, phase: 'working' });
  const [view, setView] = useState<View>({ kind: 'idle' });
  const lock = useLockdown(view.kind === 'running');
  const [picked, setPicked] = useState<number>();
  const [percent, setPercent] = useState(0);
  const [resumable, setResumable] = useState<{ done: number; total: number }>();
  const heading = useRef<HTMLHeadingElement>(null);
  const historyOnce = useRef<History | undefined>(undefined);

  const plan = useMemo(() => {
    if (!seed) return undefined;
    const record = readAdaptive(browserStorage());
    // A sitting's questions depend on what was answered before it began. While a sitting is running or finished its
    // answers are not yet saved (or are saved after), so the history is read once, when the seed is set.
    return buildPlan(unit.topics, pool, seed, historyOnce.current ?? historyFrom(record.events, unit.course, topicOf));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seed, pool, unit]);

  const refreshBar = () => setPercent(unitMasteryPercent(unit.topics.flatMap((t) => t.lessons), readAdaptive(browserStorage()), localClock(new Date()), unit.course));

  // On load: look for a saved sitting made for this page.
  useEffect(() => {
    refreshBar();
    const snapshot = readResume(browserStorage());
    const saved = savedSeed(snapshot, unit.id, PAGE);
    if (!snapshot || !saved || !avail.available) return;
    // A finished sitting has already saved its answers; leave those out so the same questions are rebuilt.
    const finished = snapshot.phase === 'results';
    historyOnce.current = historyFrom(readAdaptive(browserStorage()).events
      .filter((event) => !(finished && event.activity === 'pretest' && Object.hasOwn(snapshot.answers, event.item))), unit.course, topicOf);
    const candidate = buildPlan(unit.topics, pool, saved, historyOnce.current);
    const restored = restoreSitting(snapshot, candidate, (id) => byId.get(id)?.choices.length ?? 0);
    if (!restored) { clearResume(browserStorage()); historyOnce.current = undefined; return; }
    setSeed(saved);
    setSitting(restored);
    setResumable({ done: answeredCount(candidate, restored.answers), total: candidate.questions.length });
    if (restored.phase === 'results') setView({ kind: 'results' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const mounted = useRef(false);
  useEffect(() => {
    // Move focus to the new screen or question, but not on first load (that would draw a ring on nothing).
    if (mounted.current) heading.current?.focus(); else mounted.current = true;
  }, [view.kind, plan && answeredCount(plan, sitting.answers)]);

  function begin() {
    historyOnce.current = historyFrom(readAdaptive(browserStorage()).events, unit.course, topicOf);
    setSeed(newSeed(Date.now(), Math.random()));
    setSitting({ answers: {}, phase: 'working' });
    setPicked(undefined);
    setResumable(undefined);
    clearResume(browserStorage());
    setView({ kind: 'running' });
    lock.restart();
  }

  function persist(next: Sitting) {
    if (plan) saveResume(browserStorage(), toDraft(unit.id, PAGE, plan, next.answers, next.phase));
  }

  function advance() {
    if (!plan || picked === undefined) return;
    const question = nextQuestion(plan, sitting.answers);
    if (!question) return;
    const answers = { ...sitting.answers, [question.id]: picked };
    const done = !nextQuestion(plan, answers);
    const next: Sitting = { answers, phase: done ? 'results' : 'working' };
    setSitting(next);
    setPicked(undefined);
    if (done) finish(next);
    else { persist(next); }
  }

  function finish(next: Sitting) {
    if (!plan) return;
    const correct: Record<string, boolean> = {};
    for (const [id, choice] of Object.entries(next.answers)) correct[id] = byId.get(id)?.answer === choice;
    const storage = browserStorage();
    const record = readAdaptive(storage);
    saveAdaptive(storage, { ...record, events: capEvents([...record.events, ...eventsFor(plan, correct, localClock(new Date()), unit.course, unit.id)]) });
    persist(next);
    refreshBar();
    setView({ kind: 'results' });
  }

  if (!avail.available) {
    return (
      <section className="space-y-3 rounded-xl border border-line bg-surface p-5 sm:p-6" data-testid="pretest-thin">
        <h2 ref={heading} tabIndex={-1} className="text-lg font-semibold">Pre-test</h2>
        <p>Not enough questions yet for a pre-test here.</p>
        <p className="text-sm text-ink-soft">A pre-test needs at least {2} topics with enough questions. Practice questions will add more.</p>
      </section>
    );
  }

  const bar = (
    <div>
      <progress className="block h-2 w-full" max={100} value={percent} aria-label={`Shown so far in ${unit.title}: ${percent}%`} data-testid="unit-bar" />
      <p className="mt-1 text-sm text-ink-soft" data-testid="unit-bar-text">Shown so far in this unit: {percent}%</p>
    </div>
  );

  if (view.kind === 'idle') {
    return (
      <div className="space-y-5">
        {bar}
        <section className="space-y-3 rounded-xl border border-line bg-surface p-5 sm:p-6" data-testid="pretest-entry">
          <h2 ref={heading} tabIndex={-1} className="text-lg font-semibold">Check what you already know</h2>
          <p className="text-sm text-ink-soft">{avail.questions} questions · no timer · stop and pick up later</p>
          <div className="flex flex-wrap gap-3">
            {resumable && seed ? (
              <>
                <button type="button" className={primary} onClick={() => setView({ kind: 'running' })}>Continue the pre-test</button>
                <button type="button" className={secondary} onClick={begin}>Start over</button>
              </>
            ) : <button type="button" className={primary} onClick={begin}>Take the pre-test</button>}
            <LockdownButton state={lock.state} onToggle={() => { void lock.toggle(); }} className={lockButton} />
          </div>
          {resumable && <p className="text-sm text-ink-soft" data-testid="pretest-resume">Saved: question {Math.min(resumable.done + 1, resumable.total)} of {resumable.total}.</p>}
        </section>
      </div>
    );
  }

  if (!plan) return null;

  if (view.kind === 'stopped') {
    return (
      <section className="space-y-3 rounded-xl border border-line bg-surface p-5 sm:p-6" data-testid="pretest-stopped">
        <h2 ref={heading} tabIndex={-1} className="text-lg font-semibold">Saved for now</h2>
        <p>Your answers so far are kept on this device for 14 days. Nothing counts toward your progress until you finish.</p>
        <button type="button" className={primary} onClick={() => setView({ kind: 'running' })}>Continue the pre-test</button>
      </section>
    );
  }

  if (view.kind === 'results') {
    const correct: Record<string, boolean> = {};
    for (const [id, choice] of Object.entries(sitting.answers)) correct[id] = byId.get(id)?.answer === choice;
    const results = scorePlan(unit.topics, plan, correct);
    const groups = groupResults(results);
    const titleOf = (id: string) => unit.topics.find((t) => t.id === id);
    const first = groups.firstGap && titleOf(groups.firstGap.topic);
    return (
      <div className="space-y-6" data-testid="pretest-results">
        <h2 ref={heading} tabIndex={-1} className="text-lg font-semibold">Your pre-test results</h2>
        {groups.learn.length > 0 && (
          <section aria-labelledby="pt-learn" className="space-y-2">
            <h3 id="pt-learn" className="font-semibold">Worth learning</h3>
            <ul className="space-y-2">
              {groups.learn.map((r) => (
                <li key={r.topic} className="rounded-xl border border-dashed border-ink p-4" data-verdict="learn">
                  <p className="font-medium"><span aria-hidden="true">→ </span>{titleOf(r.topic)?.title}</p>
                  <p className="text-sm text-ink-soft">Worth learning. {learnNote(r)}</p>
                </li>
              ))}
            </ul>
          </section>
        )}
        {groups.solid.length > 0 && (
          <section aria-labelledby="pt-solid" className="space-y-2">
            <h3 id="pt-solid" className="font-semibold">Already solid</h3>
            <ul className="space-y-2">
              {groups.solid.map((r) => (
                <li key={r.topic} className="rounded-xl border border-solid border-ink p-4" data-verdict="solid">
                  <p className="font-medium"><span aria-hidden="true">✓ </span>{titleOf(r.topic)?.title}</p>
                  <p className="text-sm text-ink-soft">Already solid. You can skip this one.</p>
                </li>
              ))}
            </ul>
          </section>
        )}
        {groups.untested.length > 0 && (
          <p className="text-sm text-ink-soft" data-testid="pretest-untested">Not enough questions yet to check: {groups.untested.map((r) => titleOf(r.topic)?.title).join(', ')}.</p>
        )}
        <LockdownExits state={lock.state} />
        <p className="text-sm text-ink-soft">A pre-test is a quick look, so your progress bar counts these answers as a start and a later practice check will still come up. Skipping is your choice, and everything stays open.</p>
        {bar}
        <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap">
          {first
            ? <a className={primary} href={first.href} data-testid="pretest-primary">Start with {first.title}</a>
            : <a className={primary} href={unit.href} data-testid="pretest-primary">Review everything anyway</a>}
          {first && <a className={secondary} href={unit.href} data-testid="pretest-review-all">Review everything anyway</a>}
          <button type="button" className={secondary} onClick={begin} data-testid="pretest-retake">Retake the pre-test</button>
        </div>
      </div>
    );
  }

  const question = nextQuestion(plan, sitting.answers);
  if (!question) return null;
  const item = byId.get(question.id)!;
  const number = answeredCount(plan, sitting.answers) + 1;
  const total = plan.questions.length;
  const last = number === total;
  return (
    <section className="space-y-5" data-testid="pretest-question" aria-label="Pre-test question">
      <LockdownOverlay state={lock.state} onReturn={() => { void lock.back(); }} />
      <div>
        <p className="text-sm text-ink-soft" data-testid="pretest-count">Question {number} of {total}</p>
        <progress className="block h-2 w-full" max={total} value={number - 1} aria-label={`Question ${number} of ${total}`} />
      </div>
      <form onSubmit={(event) => { event.preventDefault(); advance(); }}>
        <fieldset className="space-y-3">
          <legend ref={heading as never} tabIndex={-1} className="text-lg font-semibold wrap-anywhere">{item.prompt}</legend>
          {item.choices.map((choice, index) => (
            <label key={`${item.id}-${index}`} className={`flex min-h-(--tap-min) cursor-pointer items-center gap-3 rounded-xl border p-3 ${picked === index ? 'border-2 border-ink' : 'border-line'}`}>
              <input type="radio" name={`q-${item.id}`} value={index} checked={picked === index} onChange={() => setPicked(index)} className="size-5 accent-ink" />
              <span className="wrap-anywhere">{choice}</span>
              {picked === index && <span aria-hidden="true" className="ml-auto">✓</span>}
            </label>
          ))}
        </fieldset>
        <div className="mt-5 flex flex-wrap gap-3">
          <button type="submit" className={primary} disabled={picked === undefined}>{last ? 'See results' : 'Next'}</button>
          <button type="button" className={secondary} onClick={() => { persist(sitting); setView({ kind: 'stopped' }); }}>Stop for now</button>
        </div>
      </form>
    </section>
  );
}
