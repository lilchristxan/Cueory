import { Suspense, lazy, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { setFlagItem } from './flagitem';
import { openPretest, type PretestLesson, type PretestView } from './pretestdata';
import { applyPretest, scorePretest, splitResults, type LessonResult } from './adaptive-learning/pretest';
import { watchQuestionAccount, type QuestionAccount, type QuestionAccountClient } from './questionaccount';
import { getSupabase, sessionStateFrom } from './supabaseclient';
import { readAdaptive, saveAdaptive } from '../scripts/adaptivestore';
import { browserStorage } from '../scripts/storage';

// The player loads only when a signed-in student's questions are ready, so it stays out of the page's initial JavaScript.
const PretestPlayer = lazy(() => import('./PretestPlayer'));

const link = 'inline-flex min-h-11 items-center rounded-sm underline underline-offset-4';
const button = 'min-h-11 rounded-pill bg-button px-5 py-2.5 text-on-button hover:bg-button-hover';

interface Props { unitTitle: string; unitHref: string; lessons: PretestLesson[] }

/**
 * Unit pre-test. A short set drawn from each lesson's published questions, checked only by check_answer, then two lists:
 * what you can skip and where to start. The result is saved on this device in the adaptive record (adaptivestore.ts).
 * Wire with client:only="react".
 */
export default function UnitPretest({ unitTitle, unitHref, lessons }: Props) {
  const [view, setView] = useState<PretestView | undefined>(undefined);
  const [attempt, setAttempt] = useState(0);
  const [accountChanged, setAccountChanged] = useState(false);
  const [results, setResults] = useState<LessonResult[] | undefined>(undefined);
  const [saved, setSaved] = useState<boolean | undefined>(undefined);
  const settled = useRef<HTMLParagraphElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const account = useRef<QuestionAccount | null>(null);

  useEffect(() => {
    let cancelled = false;
    let watched: QuestionAccount | null = null;
    setView(undefined);
    void openPretest(
      window.location.pathname,
      lessons,
      async () => {
        const client = await getSupabase() as unknown as QuestionAccountClient | null;
        if (!client || cancelled) return null;
        watched = await watchQuestionAccount(client, () => {
          if (!cancelled) { setAccountChanged(true); setFlagItem(undefined); }
        });
        if (cancelled) { watched.dispose(); return null; }
        account.current = watched;
        return watched.client;
      },
      sessionStateFrom,
    ).then(next => {
      if (!cancelled && (!watched || watched.isCurrent())) setView(next);
    }, () => { if (!cancelled) setView({ view: 'failed' }); });
    return () => { cancelled = true; watched?.dispose(); };
  }, [attempt, lessons]);

  const ready = view?.view === 'ready' ? view : undefined;
  const remote = useMemo(() => ready && { signedIn: true, transport: ready.transport, versions: ready.versions, isCurrent: account.current?.isCurrent }, [ready]);
  const versionOf = useMemo(() => new Map(ready?.versions.map(version => [version.item_id, version.id])), [ready]);
  const onCurrent = useCallback((itemId: string | undefined) => {
    const itemVersionId = itemId && versionOf.get(itemId);
    setFlagItem(itemId && itemVersionId ? { itemId, itemVersionId } : undefined);
  }, [versionOf]);
  useEffect(() => () => setFlagItem(undefined), []);

  const onFinish = useCallback((correct: Record<string, boolean>) => {
    if (!ready) return;
    const right = new Set(Object.keys(correct).filter(id => correct[id]));
    const lessonIds = lessons.map(lesson => lesson.id);
    const scored = scorePretest(lessonIds, ready.draws, right);
    const storage = browserStorage();
    const now = new Date();
    const pad = (n: number) => String(n).padStart(2, '0');
    // The device's local calendar day, the same day rule the other practice pages save.
    const today = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
    setSaved(saveAdaptive(storage, applyPretest(readAdaptive(storage), lessonIds, scored, today)));
    setResults(scored);
    setFlagItem(undefined);
  }, [ready, lessons]);

  useLayoutEffect(() => { if (results) heading.current?.focus(); }, [results]);
  // Only after a retake: on first load focus stays at the top of the page so the skip link is still first.
  useLayoutEffect(() => { if (attempt > 0 && !results && view && view.view !== 'ready') settled.current?.focus(); }, [attempt, view, results]);

  const retake = () => { setResults(undefined); setSaved(undefined); setAttempt(count => count + 1); };

  if (accountChanged) return <p role="status">your signed-in account changed. <a className={link} href={window.location.pathname}>reload the pre-test</a> to start again.</p>;
  if (results) return <Results unitHref={unitHref} lessons={lessons} results={results} saved={saved === true} heading={heading} onRetake={retake} />;
  if (!view) return <p role="status" data-testid="pretest-loading" className="text-sm text-ink-soft">loading the pre-test…</p>;
  if (view.view === 'off') return <p ref={settled} tabIndex={-1} role="status" data-testid="pretest-closed">real questions open soon. <a className={link} href={unitHref}>back to the unit</a></p>;
  if (view.view === 'signed-out') {
    const next = encodeURIComponent(view.next);
    return (
      <p ref={settled} tabIndex={-1} role="status" data-testid="pretest-signed-out">
        <a className={link} href={`/signin?next=${next}`}>sign in</a> to take the pre-test, or{' '}
        <a className={link} href={`/signup?next=${next}`}>create a free account</a>.
      </p>
    );
  }
  if (view.view === 'empty') {
    return (
      <p ref={settled} tabIndex={-1} role="status" data-testid="pretest-empty">
        there are not enough published questions for a pre-test of this unit yet. <a className={link} href={unitHref}>back to the unit</a>
      </p>
    );
  }
  if (view.view === 'failed' || !ready || !remote) {
    return (
      <div>
        <p role="alert" data-testid="pretest-failed">couldn't load the pre-test. please try again.</p>
        <button type="button" className={`${button} mt-4`} onClick={retake}>try again</button>
      </div>
    );
  }
  const lessonCount = ready.draws.length;
  return (
    <div>
      <p ref={settled} tabIndex={-1} className="mb-6 text-sm font-medium text-ink-soft" data-testid="pretest-intro">
        {ready.questions.length} questions from {lessonCount} {lessonCount === 1 ? 'lesson' : 'lessons'} in {unitTitle}. answer what you can: it only decides where to start.
      </p>
      <Suspense fallback={<p role="status" className="text-sm text-ink-soft">loading the pre-test…</p>}>
        <PretestPlayer questions={ready.questions} remote={remote} onCurrent={onCurrent} onFinish={onFinish} hideRetry />
      </Suspense>
    </div>
  );
}

function Results({ unitHref, lessons, results, saved, heading, onRetake }: {
  unitHref: string; lessons: PretestLesson[]; results: LessonResult[]; saved: boolean;
  heading: React.RefObject<HTMLHeadingElement | null>; onRetake: () => void;
}) {
  const { skip, start } = splitResults(results);
  const byId = new Map(lessons.map(lesson => [lesson.id, lesson]));
  const word = (result: LessonResult) =>
    result.status === 'not-tested' ? 'not tested' : `${result.right} of ${result.asked} right`;
  const items = (list: LessonResult[], testId: string) => (
    <ul className="mt-3 space-y-2" data-testid={testId}>
      {list.map(result => {
        const lesson = byId.get(result.lesson);
        if (!lesson) return null;
        return (
          <li key={result.lesson} className="wrap-anywhere">
            <a className={`${link} font-medium`} href={lesson.href}>{lesson.title}</a>
            <span className="ml-2 text-sm text-ink-soft">{word(result)}</span>
          </li>
        );
      })}
    </ul>
  );
  return (
    <div data-testid="pretest-results">
      <h2 ref={heading} tabIndex={-1} className="text-lg font-semibold">your pre-test result</h2>
      <section className="mt-6" aria-labelledby="pretest-skip">
        <h3 id="pretest-skip" className="font-medium">you can skip</h3>
        {skip.length > 0 ? items(skip, 'pretest-skip') : <p className="mt-2 text-sm text-ink-soft" data-testid="pretest-skip-none">no lesson was fully right this time.</p>}
      </section>
      <section className="mt-6" aria-labelledby="pretest-start">
        <h3 id="pretest-start" className="font-medium">start here</h3>
        {start.length > 0 ? items(start, 'pretest-start') : <p className="mt-2 text-sm text-ink-soft" data-testid="pretest-start-none">nothing to start: every lesson was fully right.</p>}
      </section>
      <p className="mt-6 text-sm text-ink-soft" role="status" data-testid="pretest-saved">
        {saved ? 'saved on this device. the unit page now marks what you can skip.' : "couldn't save this result on this device, so the unit page won't show it."}
      </p>
      <div className="mt-6 flex flex-col gap-3 sm:flex-row">
        <button type="button" className={button} onClick={onRetake}>retake</button>
        <a className={`${link} justify-center rounded-pill border border-control px-6`} href={unitHref}>back to the unit</a>
      </div>
    </div>
  );
}
