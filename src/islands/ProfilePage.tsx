import { lazy, Suspense, useEffect, useId, useRef, useState } from 'react';
import { browserStorage, type KeyValueStorage } from '../scripts/storage';
import { localDay } from '../scripts/localday';
import { examPlanRow } from './examplanimport';
import {
  emptyProgress,
  isCourse,
  isExamDate,
  migrateLegacyStars,
  readProgress,
  saveProgress,
  withOnboarding,
  type CourseId,
  type Progress,
} from '../scripts/progress';
import { GAME_STATS_CHANGED_EVENT, loadStats, STATS_STORAGE_KEY } from './gameresults';
import type { GameStats } from './gamestats';
import type { DeckDefinition } from './progressview';
import {
  loadExamPlan,
  loadExamPlans,
  saveSetupToAccount,
  supabaseExamPlans,
  SYNC_MESSAGES,
  type ExamPlanClient,
  type ExamPlanSyncDb,
} from './examplansync';
import { getSupabase, type SessionState } from './supabaseclient';
// Loaded after the first paint so the offer's import code stays out of the page's initial JavaScript budget.
const GuestImportOffer = lazy(() => import('./GuestImportOffer.tsx'));
import {
  PROFILE_SIGNIN_REDIRECT,
  countdownParts,
  courseMasterySummary,
  profileDisplayName,
  profileInitial,
  profileNumbers,
  ringDash,
  studyDaysBoard,
} from './profile';

export interface ProfileAdapters {
  session(): Promise<SessionState>;
  readDisplayName(userId: string): Promise<string | null>;
  examPlansDb?(userId: string): ExamPlanSyncDb | null;
  onIdentityChange?(onChange: (userId: string | null) => void): () => void;
  redirect?(url: string): void;
}

function defaultAdapters(): ProfileAdapters | null {
  return null;
}

async function resolveAdapters(supplied: ProfileAdapters | null | undefined): Promise<ProfileAdapters | null> {
  if (supplied !== undefined) return supplied;
  const client = await getSupabase();
  if (!client) return defaultAdapters();
  return {
    session: async () => {
      const { data, error } = await client.auth.getSession();
      const user = !error ? data.session?.user : undefined;
      if (!user) return { signedIn: false };
      return { signedIn: true, userId: user.id, email: user.email ?? '' };
    },
    readDisplayName: async (userId: string) => {
      const { data, error } = await client
        .from('profiles')
        .select('display_name')
        .eq('id', userId)
        .maybeSingle();
      if (error || !data) return null;
      const value = (data as { display_name?: unknown }).display_name;
      return typeof value === 'string' ? value : null;
    },
    examPlansDb: (userId: string) =>
      supabaseExamPlans(client as unknown as ExamPlanClient, userId, async () => {
        const { data, error } = await client.auth.getSession();
        if (error) return 'unknown';
        const activeId = data.session?.user?.id;
        return activeId === userId ? 'same' : 'changed';
      }),
    onIdentityChange: (onChange) => {
      const { data } = client.auth.onAuthStateChange((_event, session) => {
        onChange(session?.user?.id ?? null);
      });
      return () => data.subscription.unsubscribe();
    },
    redirect: (url: string) => window.location.replace(url),
  };
}

function CameraIcon({ sizeClass }: { sizeClass?: string }) {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      aria-hidden="true"
      focusable="false"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={sizeClass}
    >
      <path d="M4 7h3l2-2.5h6L17 7h3v12H4z" />
      <circle cx="12" cy="13" r="3.5" />
    </svg>
  );
}

type Phase =
  | { kind: 'loading' | 'redirecting' }
  | {
      kind: 'ready';
      adapters: ProfileAdapters;
      userId: string;
      email: string;
      displayName: string | null;
    };

interface Props {
  decks: readonly DeckDefinition[];
  adapters?: ProfileAdapters | null;
  activeStudyDays?: readonly string[];
}

/** /profile (Task B, #1514): signed-in student profile matching sources 1 and 2. */
export default function ProfilePage({ decks, adapters: supplied, activeStudyDays = [] }: Props) {
  const storage: KeyValueStorage | undefined = browserStorage();
  const dateInputId = useId();
  const [phase, setPhase] = useState<Phase>({ kind: 'loading' });
  const [progress, setProgress] = useState<Progress>(() => (storage ? migrateLegacyStars(storage) : emptyProgress()));
  const [stats, setStats] = useState<GameStats>(() => {
    const saved = loadStats(storage, localDay(new Date()));
    return saved.on ? saved.stats : [];
  });
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [editingDate, setEditingDate] = useState(false);
  const [draftDate, setDraftDate] = useState('');
  const [dateError, setDateError] = useState('');
  const [dateNote, setDateNote] = useState('');
  const [savingDate, setSavingDate] = useState(false);
  const dateTriggerRef = useRef<HTMLButtonElement>(null);
  const dateInputRef = useRef<HTMLInputElement>(null);
  const focusTriggerAfterClose = useRef(false);
  const shownUser = useRef<string | null>(null);
  shownUser.current = phase.kind === 'ready' ? phase.userId : null;

  useEffect(() => {
    if (editingDate) {
      dateInputRef.current?.focus();
    } else if (focusTriggerAfterClose.current) {
      focusTriggerAfterClose.current = false;
      dateTriggerRef.current?.focus();
    }
  }, [editingDate]);

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    const refresh = () => {
      if (storage) setProgress(migrateLegacyStars(storage));
      const saved = loadStats(storage, localDay(new Date()));
      setStats(saved.on ? saved.stats : []);
    };
    const onStorage = (event: StorageEvent) => {
      if (event.key === null || event.key === STATS_STORAGE_KEY || event.key === 'cueory-progress') refresh();
    };
    const onVisible = () => {
      if (document.visibilityState === 'visible') refresh();
    };
    window.addEventListener('storage', onStorage);
    window.addEventListener('focus', refresh);
    window.addEventListener(GAME_STATS_CHANGED_EVENT, refresh);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.removeEventListener('storage', onStorage);
      window.removeEventListener('focus', refresh);
      window.removeEventListener(GAME_STATS_CHANGED_EVENT, refresh);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [storage]);

  useEffect(() => {
    let active = true;
    let stopWatch = () => {};
    void (async () => {
      const resolved = await resolveAdapters(supplied);
      if (!active) return;
      const goSignIn = (redirectFn?: (url: string) => void) => {
        setPhase({ kind: 'redirecting' });
        (redirectFn ?? ((url: string) => window.location.replace(url)))(PROFILE_SIGNIN_REDIRECT);
      };
      if (!resolved) {
        goSignIn();
        return;
      }
      if (resolved.onIdentityChange) {
        stopWatch = resolved.onIdentityChange((nextUserId) => {
          if (!active) return;
          if (!nextUserId) {
            goSignIn(resolved.redirect);
            return;
          }
          if (shownUser.current !== null && nextUserId !== shownUser.current) {
            window.location.reload();
          }
        });
      }
      const session = await resolved.session();
      if (!active) return;
      if (!session.signedIn) {
        goSignIn(resolved.redirect);
        return;
      }
      const displayName = await resolved.readDisplayName(session.userId).catch(() => null);
      if (!active) return;
      setPhase({ kind: 'ready', adapters: resolved, userId: session.userId, email: session.email, displayName });

      const db = resolved.examPlansDb?.(session.userId);
      if (db && storage) {
        const loaded = await loadExamPlan(db, () => readProgress(storage).onboarding);
        if (!active) return;
        if (loaded.ok && loaded.onboarding) {
          const next = withOnboarding(readProgress(storage), loaded.onboarding);
          if (saveProgress(storage, next)) setProgress(next);
        }
      }
    })().catch(() => {
      if (active) {
        setPhase({ kind: 'redirecting' });
        (supplied?.redirect ?? ((url: string) => window.location.replace(url)))(PROFILE_SIGNIN_REDIRECT);
      }
    });
    return () => {
      active = false;
      stopWatch();
    };
  }, [supplied, storage]);

  const today = localDay(new Date(nowMs));
  const ready = phase.kind === 'ready';
  const displayName = ready ? profileDisplayName(phase.displayName, phase.email) : 'profile';
  const initial = ready ? profileInitial(phase.displayName, phase.email) : 'c';
  const daysBoard = studyDaysBoard(activeStudyDays, today);
  const { course, examDate } = progress.onboarding;
  const countdown = countdownParts(examDate, nowMs);
  const mastery = courseMasterySummary(course);
  const numbers = profileNumbers(progress, decks, stats, today);

  const openDateEditor = () => {
    setDraftDate(examDate ?? '');
    setDateError('');
    setDateNote('');
    setEditingDate(true);
  };

  const saveExamDate = async () => {
    if (savingDate || !ready) return;
    const trimmed = draftDate.trim();
    if (!trimmed) {
      setDateError('choose a date or tap cancel.');
      return;
    }
    if (!isExamDate(trimmed)) {
      setDateError('that doesn’t look like a valid date.');
      return;
    }
    const chosenCourse: CourseId | null = isCourse(course) ? course : null;
    const candidate = examPlanRow({ course: chosenCourse ?? 'fundamentals', examDate: trimmed, done: true }, today);
    if (!candidate.ok) {
      setDateError(candidate.message);
      return;
    }
    setSavingDate(true);
    setDateError('');
    setDateNote('');

    const beforeOnboarding = { course: chosenCourse, examDate: examDate ?? null, done: true };
    const nextOnboarding = { course: chosenCourse, examDate: trimmed, done: true };
    if (storage) {
      const nextProgress = withOnboarding(readProgress(storage), nextOnboarding);
      saveProgress(storage, nextProgress);
      setProgress(nextProgress);
    }

    if (!chosenCourse) {
      setDateNote(SYNC_MESSAGES.noCourse);
      focusTriggerAfterClose.current = true;
      setEditingDate(false);
      setSavingDate(false);
      return;
    }

    const db = phase.adapters.examPlansDb?.(phase.userId);
    if (db) {
      const loaded = await loadExamPlans(db);
      const result = await saveSetupToAccount(db, {
        plans: loaded.ok ? loaded.plans : null,
        deviceBefore: beforeOnboarding,
        after: nextOnboarding,
        clearedDate: false,
        today,
      });
      if (result.status === 'saved' || result.status === 'unchanged') {
        if (result.status === 'saved') setDateNote(result.message);
        focusTriggerAfterClose.current = true;
        setEditingDate(false);
      } else {
        setDateError(result.message);
      }
    } else {
      focusTriggerAfterClose.current = true;
      setEditingDate(false);
    }
    setSavingDate(false);
  };

  const clearExamDate = async () => {
    if (savingDate || !ready) return;
    setSavingDate(true);
    setDateError('');
    setDateNote('');
    const existingCourse = isCourse(course) ? course : null;
    const beforeOnboarding = { course: existingCourse, examDate: examDate ?? null, done: true };
    const nextOnboarding = { course: existingCourse, examDate: null, done: true };
    if (storage) {
      const nextProgress = withOnboarding(readProgress(storage), nextOnboarding);
      saveProgress(storage, nextProgress);
      setProgress(nextProgress);
    }
    const db = phase.adapters.examPlansDb?.(phase.userId);
    if (db && existingCourse) {
      const loaded = await loadExamPlans(db);
      const result = await saveSetupToAccount(db, {
        plans: loaded.ok ? loaded.plans : null,
        deviceBefore: beforeOnboarding,
        after: nextOnboarding,
        clearedDate: true,
        today,
      });
      if (result.status === 'failed') {
        setDateError(result.message);
        setSavingDate(false);
        dateInputRef.current?.focus();
        return;
      }
      if (result.status === 'removed') setDateNote(result.message);
    }
    setDraftDate('');
    focusTriggerAfterClose.current = true;
    setEditingDate(false);
    setSavingDate(false);
  };

  return (
    <div className="profile-shell" data-testid="profile-page">
      <div className="profile-blobs" aria-hidden="true">
        <div className="profile-blob profile-blob-copper" />
        <div className="profile-blob profile-blob-teal" />
        <div className="profile-blob profile-blob-green" />
      </div>

      <div className="profile-banner">
        <div className="profile-banner-radial" aria-hidden="true" />
        <div className="profile-banner-fade" aria-hidden="true" />
        <button
          type="button"
          className="profile-camera-cover"
          disabled
          aria-label="add a cover photo, available soon"
          data-testid="profile-cover-camera"
        >
          <CameraIcon />
        </button>
      </div>

      <div className="profile-main">
        <section className="profile-hero-section">
          <div className="profile-hero-row">
            <div className="profile-avatar-wrap">
              <div className="profile-avatar-ring" aria-hidden="true">
                <div className="profile-avatar-core" data-testid="profile-avatar-initial">
                  {initial}
                </div>
              </div>
              <button
                type="button"
                className="profile-camera-avatar"
                disabled
                aria-label="change profile picture, available soon"
                data-testid="profile-avatar-camera"
              >
                <CameraIcon sizeClass="profile-camera-icon-sm" />
              </button>
            </div>

            <div className="profile-identity">
              <h1 className="profile-display-name" data-testid="profile-display-name">
                {displayName}
              </h1>
              {!ready && (
                <p role="status" className="profile-meta" data-testid="profile-loading">
                  {phase.kind === 'redirecting' ? 'taking you to sign in…' : 'opening your profile…'}
                </p>
              )}
            </div>
          </div>
        </section>

        {ready && (
          <>
            {/* Sign-in lands here: the offer shows only to a signed-in student with saved progress to bring in. */}
            <Suspense fallback={null}>
              <GuestImportOffer />
            </Suspense>
            <section className="profile-glass profile-days-card" aria-labelledby="days-h">
              <div className="profile-card-head">
                <h2 id="days-h" className="profile-days-heading">
                  30-minute study days
                </h2>
                <p className="profile-meta" data-testid="profile-study-days-count">
                  {daysBoard.countLabel}
                </p>
              </div>
              <div
                role="img"
                aria-label={daysBoard.ariaLabel}
                className="profile-days-grid"
                data-testid="profile-study-days-grid"
              >
                {daysBoard.cells.map((cell) => (
                  <div
                    key={cell.index}
                    className="profile-day-cell"
                    data-today={cell.isToday ? 'true' : undefined}
                    data-active={cell.active ? 'true' : undefined}
                  />
                ))}
              </div>
              <div className="profile-days-foot">
                <span>30 days ago</span>
                <span>today</span>
              </div>
            </section>

            <section className="profile-two-col">
              <div className="profile-glass profile-countdown-card">
                <div className="profile-card-head">
                  <h2 className="profile-card-heading">countdown</h2>
                  <p className="profile-meta" data-testid="profile-countdown-status">
                    {countdown.statusText}
                  </p>
                </div>
                <p className="profile-countdown-sub">your next quiz or exam</p>
                <div className="profile-countdown-row" data-testid="profile-countdown-boxes">
                  <div className="profile-countdown-box">
                    <p className="profile-countdown-value" data-testid="profile-countdown-days">
                      {countdown.days}
                    </p>
                    <p className="profile-countdown-unit">days</p>
                  </div>
                  <div className="profile-countdown-box">
                    <p className="profile-countdown-value" data-testid="profile-countdown-hours">
                      {countdown.hours}
                    </p>
                    <p className="profile-countdown-unit">hours</p>
                  </div>
                  <div className="profile-countdown-box">
                    <p className="profile-countdown-value" data-testid="profile-countdown-minutes">
                      {countdown.minutes}
                    </p>
                    <p className="profile-countdown-unit">minutes</p>
                  </div>
                </div>
                {!editingDate ? (
                  <button
                    ref={dateTriggerRef}
                    type="button"
                    className="profile-pill profile-pill-start"
                    onClick={openDateEditor}
                    data-testid="profile-add-date"
                  >
                    {countdown.hasDate ? 'change date' : 'add a date'}
                  </button>
                ) : (
                  <div className="profile-date-editor" data-testid="profile-date-editor">
                    <label htmlFor={dateInputId} className="profile-date-label">
                      exam date
                    </label>
                    <input
                      ref={dateInputRef}
                      id={dateInputId}
                      type="date"
                      min="2000-01-01"
                      max="2100-12-31"
                      value={draftDate}
                      onChange={(event) => {
                        setDraftDate(event.currentTarget.value);
                        setDateError('');
                      }}
                      className="profile-date-input"
                    />
                    {dateError && (
                      <p role="alert" className="profile-meta">
                        {dateError}
                      </p>
                    )}
                    <div className="profile-date-actions">
                      <button
                        type="button"
                        className="profile-pill"
                        disabled={savingDate}
                        onClick={() => void saveExamDate()}
                      >
                        {savingDate ? 'saving…' : 'save date'}
                      </button>
                      {countdown.hasDate && (
                        <button
                          type="button"
                          className="profile-pill"
                          disabled={savingDate}
                          onClick={() => void clearExamDate()}
                        >
                          clear the date
                        </button>
                      )}
                      <button
                        type="button"
                        className="profile-pill"
                        disabled={savingDate}
                        onClick={() => {
                          focusTriggerAfterClose.current = true;
                          setEditingDate(false);
                        }}
                      >
                        cancel
                      </button>
                    </div>
                  </div>
                )}
                {dateNote && (
                  <p role="status" className="profile-meta">
                    {dateNote}
                  </p>
                )}
              </div>

              <div className="profile-glass profile-mastery-card">
                <div className="profile-card-head">
                  <h2 className="profile-card-heading">course mastery</h2>
                  <p className="profile-meta" data-testid="profile-mastery-course">
                    {mastery.courseLabel}
                  </p>
                </div>
                <div className="profile-mastery-body">
                  <svg
                    role="img"
                    aria-label={mastery.ariaLabel}
                    width="160"
                    height="160"
                    viewBox="0 0 160 160"
                    className="profile-mastery-rings"
                  >
                    <circle cx="80" cy="80" r="70" fill="none" className="profile-ring-copper" strokeOpacity=".22" strokeWidth="15" />
                    <circle
                      cx="80"
                      cy="80"
                      r="70"
                      fill="none"
                      className="profile-ring-copper"
                      strokeWidth="15"
                      strokeLinecap="round"
                      strokeDasharray={ringDash(mastery.tests, 70)}
                      transform="rotate(-90 80 80)"
                    />
                    <circle cx="80" cy="80" r="52" fill="none" className="profile-ring-teal" strokeOpacity=".22" strokeWidth="15" />
                    <circle
                      cx="80"
                      cy="80"
                      r="52"
                      fill="none"
                      className="profile-ring-teal"
                      strokeWidth="15"
                      strokeLinecap="round"
                      strokeDasharray={ringDash(mastery.quizzes, 52)}
                      transform="rotate(-90 80 80)"
                    />
                    <circle cx="80" cy="80" r="34" fill="none" className="profile-ring-green" strokeOpacity=".22" strokeWidth="15" />
                    <circle
                      cx="80"
                      cy="80"
                      r="34"
                      fill="none"
                      className="profile-ring-green"
                      strokeWidth="15"
                      strokeLinecap="round"
                      strokeDasharray={ringDash(mastery.adaptive, 34)}
                      transform="rotate(-90 80 80)"
                    />
                  </svg>
                  <div className="profile-mastery-legend">
                    <p className="profile-mastery-total" data-testid="profile-mastery-percent">
                      {mastery.overall}%
                      <span className="profile-mastery-total-label">mastered</span>
                    </p>
                    <div className="profile-legend-row">
                      <span aria-hidden="true" className="profile-legend-dot profile-legend-dot-copper" />
                      <span className="profile-legend-name">end-of-module tests</span>
                      <span className="profile-legend-val">{mastery.tests}%</span>
                    </div>
                    <div className="profile-legend-row">
                      <span aria-hidden="true" className="profile-legend-dot profile-legend-dot-teal" />
                      <span className="profile-legend-name">quizzes</span>
                      <span className="profile-legend-val">{mastery.quizzes}%</span>
                    </div>
                    <div className="profile-legend-row">
                      <span aria-hidden="true" className="profile-legend-dot profile-legend-dot-green" />
                      <span className="profile-legend-name">adaptive practice</span>
                      <span className="profile-legend-val">{mastery.adaptive}%</span>
                    </div>
                  </div>
                </div>
              </div>
            </section>

            <section aria-label="your numbers" className="profile-stats-grid" data-testid="profile-stats-grid">
              <div className="profile-glass profile-stat-card">
                <p className="profile-stat-num profile-stat-num-copper" data-testid="profile-stat-day-streak">
                  {numbers.dayStreak}
                </p>
                <p className="profile-stat-label">day streak</p>
              </div>
              <div className="profile-glass profile-stat-card">
                <p className="profile-stat-num profile-stat-num-teal" data-testid="profile-stat-cards-known">
                  {numbers.cardsKnown}
                </p>
                <p className="profile-stat-label">cards known</p>
              </div>
              <div className="profile-glass profile-stat-card">
                <p className="profile-stat-num profile-stat-num-crimson" data-testid="profile-stat-best-streak">
                  {numbers.bestStreak}
                </p>
                <p className="profile-stat-label">best streak</p>
              </div>
              <div className="profile-glass profile-stat-card">
                <p className="profile-stat-num profile-stat-num-green" data-testid="profile-stat-games-played">
                  {numbers.gamesPlayed}
                </p>
                <p className="profile-stat-label">games played</p>
              </div>
            </section>
          </>
        )}
      </div>
    </div>
  );
}
