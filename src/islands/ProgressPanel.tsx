import { useEffect, useState } from 'react';
import {
  COURSES,
  examDateWords,
  localDay,
  migrateLegacyStars,
  readProgress,
  saveProgress,
  withOnboarding,
} from '../scripts/progress';
import { browserStorage } from '../scripts/storage';
import { connectExamPlans, isConnectFailure, loadExamPlan, loadTickets } from './examplansync';
import ProgressRing from './ProgressRing';
import { examCountdown, progressView } from './progressview';

interface Deck {
  id: string;
  title: string;
  /** Card ids in the deck; saved ids no longer in it aren't counted. */
  cardIds: string[];
}

interface Props {
  decks: Deck[];
  /** Where the setup questions are; null while the live build holds them back (accounts closed). */
  setupHref?: string | null;
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/**
 * What this browser keeps for the student (D-69).
 * Nothing here is sent anywhere. Rendered only in the browser (client:only).
 * Signed in (Task 145), the account's exam date is read on load and wins over the device's; it is only read here.
 */
export default function ProgressPanel({ decks, setupHref = '/start' }: Props) {
  const [storage] = useState(browserStorage);
  // Stars saved before D-69 move into the record first, so this page shows (and forgets) all of it.
  const [progress, setProgress] = useState(() => migrateLegacyStars(storage));
  const [syncNote, setSyncNote] = useState('');
  // "forget my progress" cancels a load still on its way, so the account's answers aren't written back afterwards.
  const [loads] = useState(loadTickets);

  useEffect(() => {
    const current = loads.start();
    let live = true;
    void (async () => {
      const db = await connectExamPlans();
      if (!db || isConnectFailure(db) || !live) return;
      if (!current()) return;
      const loaded = await loadExamPlan(db, () => readProgress(storage).onboarding);
      if (!live || !current()) return;
      if (!loaded.ok) setSyncNote(loaded.message);
      else if (loaded.onboarding && saveProgress(storage, withOnboarding(readProgress(storage), loaded.onboarding))) {
        setProgress(migrateLegacyStars(storage));
      }
    })();
    return () => {
      live = false;
      loads.cancel();
    };
  }, [storage, loads]);

  // Studying in another tab changes what's saved. Read it again when another tab saves, and when this page comes back
  // into view, so the page, the download and "forget" always match what's actually kept.
  useEffect(() => {
    const refresh = () => setProgress(migrateLegacyStars(storage));
    const onVisible = () => document.visibilityState === 'visible' && refresh();
    window.addEventListener('storage', refresh);
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.removeEventListener('storage', refresh);
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [storage]);

  const { course, examDate, done } = progress.onboarding;
  const view = progressView(progress, decks);
  const countdown = examCountdown(examDate, localDay(new Date()));

  if (!storage) {
    return (
      <p className="text-lg">
        this browser isn’t letting cueory save anything (a private window or strict settings), so nothing is kept here.
      </p>
    );
  }

  return (
    <div>
      <section aria-labelledby="answers-heading" className="rounded-xl border border-line bg-surface p-5">
        <h2 id="answers-heading" className="text-xl">your setup answers</h2>
        {course || examDate ? (
          <ul className="mt-3 space-y-1">
            <li>course: {course ? COURSES.find((c) => c.id === course)!.label : 'not picked'}</li>
            <li>exam: {examDate ? examDateWords(examDate) : 'no date'}</li>
          </ul>
        ) : (
          <p className="mt-3 text-ink-soft">{done ? 'you skipped these.' : 'you haven’t answered them yet.'}</p>
        )}
        {countdown && <p className="mt-3 text-ink-soft">{countdown}</p>}
        {syncNote && <p className="mt-3 text-ink-soft" role="status" data-testid="exam-sync">{syncNote}</p>}
        {setupHref && (
          <p className="mt-3">
            <a href={setupHref}>{course || examDate ? 'change your answers' : 'answer two quick questions'}</a>
          </p>
        )}
      </section>

      <section aria-labelledby="decks-heading" className="mt-section">
        <h2 id="decks-heading" className="text-xl">card decks</h2>
        {!view.hasSavedDecks && (
          <p className="mt-3 text-ink-soft">nothing saved yet. piles and stars from card decks show up here.</p>
        )}
        {view.overall.total > 0 && (
          <div className="mt-4 rounded-xl border border-line bg-surface p-5">
            <h3 className="text-lg">across current decks</h3>
            <div className="mt-3 flex flex-wrap items-center gap-4">
              <ProgressRing
                label="overall card progress"
                know={view.overall.know}
                learning={view.overall.learning}
                notStarted={view.overall.notStarted}
              />
              <p className="text-sm text-ink-soft">
                {view.overall.know} know it · {view.overall.learning} still learning · {view.overall.notStarted} not started
              </p>
            </div>
          </div>
        )}
        <ul className="mt-4 grid gap-4 sm:grid-cols-2">
          {view.decks.map((line) => (
            <li key={line.id} className="min-w-0 rounded-xl border border-line p-5">
              <h3 className="text-lg">{line.title}</h3>
              <div className="mt-3 flex flex-wrap items-center gap-4">
                {line.notStarted !== null && (
                  <ProgressRing
                    label={line.title}
                    know={line.know}
                    learning={line.learning}
                    notStarted={line.notStarted}
                  />
                )}
                <div>
                  <span className="block text-sm text-ink-soft">
                    {line.know} know it · {line.learning} still learning · {plural(line.starred, 'star', 'stars')}
                  </span>
                  <span className="mt-1 block text-sm text-ink-soft">
                    {line.notStarted === null ? 'not started: unknown for this retired deck' : <>{line.notStarted} not started</>}
                  </span>
                </div>
              </div>
              {!line.retired && (
                <a href="/learn" className="mt-3 inline-flex min-h-11 items-center underline">study now</a>
              )}
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
