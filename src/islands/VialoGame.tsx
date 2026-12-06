import '../styles/vialo.css';
import { useRefreshOnStatsChange } from './finishstatsrefresh';
import { lazy, Suspense, useEffect, useMemo, useRef, useState, type CSSProperties, type FormEvent } from 'react';
import {
  cleanGuess,
  dayNumber,
  GUESSES,
  guessesLeft,
  guessInWords,
  letterMarks,
  MARK_SYMBOL,
  MARK_WORDS,
  playablePuzzles,
  playGuess,
  puzzleForDay,
  untilNextPuzzle,
  waitInWords,
  wordProblem,
  WORD_LENGTH,
  type Mark,
  type PulseState,
} from './pulse';
import { gameName } from '../config/games';
import {
  canSetVialoHardMode,
  loadVialoHardMode,
  rememberVialoHardMode,
  setVialoHardMode,
  startVialo,
  vialoShareText,
} from './vialo';
import { dayLabel } from './daily';
import { heldRounds, loadStats, localDay, reportProgress, reportRound } from './gameresults';
import { dailyStats, recordResult, type DailyStats, type GameStats } from './gamestats';
import { loadWordList } from './pillowords';
import { useStatsVisible } from './gamestatsgate';
import ResultBrandMark from './ResultBrandMark';
import { useGameHelp } from './GameHelp';
import GameHeader from './GameHeader';
import { useSharedGameSettings } from './GameSettings.tsx';
import { playGameCue } from './gamesound';
import { browserStorage } from '../scripts/storage';
import { FORFEIT_EVENT, rememberedForfeits } from './forfeitmemory';

/** The event vialo heard before the shared one; still accepted, with just the day in its detail. */
const VIALO_FORFEIT_EVENT = 'cueory:vialo-forfeited';
import { VIALO_KEY_ROWS } from './vialokeys';
import { loadVialoSave, saveVialoGuesses } from './vialosave';
import { newTimer, pauseTimer, resumeTimer, startTimer, stopTimer, timerElapsed, type SolveTimer } from './vialotimer';
import { site } from '../config/site';
import { focusBack } from './focusback';

// The share card and its canvas drawing code load only once a game has ended.
const VialoShare = lazy(() => import('./VialoShare'));

/** "0:42": whole seconds, rounded down. Kept here (not imported from the sticker module) so the first load stays small. */
function clock(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

interface Puzzle {
  word: string;
  cue: string;
}

interface Props {
  /** Sample puzzles: the page picks one for the visitor's own date. */
  puzzles: Puzzle[];
  /** The page's Frame owns the gear and the "?" (GameFrame, top right of the play area); this game keeps only the dialogs. */
  framed?: boolean;
}

const columns = Array.from({ length: WORD_LENGTH }, (_, i) => i);

type FinishStats = { on: false } | { on: true; stats: DailyStats; todayRow: number | undefined };

function finishStats(day: string): FinishStats {
  const saved = loadStats(browserStorage(), day);
  if (!saved.on) return { on: false };
  const all = heldRounds().reduce<GameStats>((kept, round) => recordResult(kept, round), saved.stats);
  const today = all.find((result) => (result.game === 'vialo' || result.game === 'pulse') && result.day === day);
  return { on: true, stats: dailyStats(all, 'vialo', day, GUESSES), todayRow: today?.solved ? today.tries : undefined };
}

function VialoLegend() {
  return (
    <ul className="vialo-legend flex flex-col gap-3 text-sm" aria-label="what the marks mean" data-testid="vialo-legend">
      {(['here', 'elsewhere', 'absent'] as const).map((mark) => (
        <li key={mark} className="vialo-legend-row">
          <span className={`vialo-pill vialo-${mark}`} aria-hidden="true">
            a
          </span>
          <span>
            {mark === 'here' ? 'in its place' : mark === 'elsewhere' ? 'in the word, somewhere else' : 'not in the word'}
          </span>
        </li>
      ))}
    </ul>
  );
}

function Setting({ label, on, onChange, disabled, note }: {
  label: string;
  on: boolean;
  onChange: () => void;
  disabled?: boolean;
  note?: string;
}) {
  const id = `vialo-setting-${label.replace(/\W+/g, '-')}`;
  return (
    <li className="vialo-setting">
      <button
        type="button"
        role="switch"
        aria-checked={on}
        aria-disabled={disabled || undefined}
        aria-describedby={note ? `${id}-note` : undefined}
        className="vialo-switch"
        onClick={() => {
          if (!disabled) onChange();
        }}
      >
        <span>{label}</span>
        <span aria-hidden="true" className="font-bold">
          {on ? 'on' : 'off'}
        </span>
      </button>
      {note && (
        <p id={`${id}-note`} className="mt-1 text-sm text-ink-soft">
          {note}
        </p>
      )}
    </li>
  );
}

function Pocket({ letter, mark, typed, next }: { letter?: string; mark?: Mark; typed?: boolean; next?: boolean }) {
  const kind = mark ? ` vialo-${mark}` : typed ? ' vialo-typed' : next ? ' vialo-next' : '';
  return (
    <span className="vialo-pocket">
      <span className={`vialo-pill${kind}`}>
        {letter && <span className="vialo-letter">{letter}</span>}
      </span>
    </span>
  );
}

export default function VialoGame({ puzzles, framed = false }: Props) {
  // The finish screen's played, win % and streak numbers are for signed-in players only; they are still recorded here.
  const statsVisible = useStatsVisible();
  const today = useMemo(() => new Date(), []);
  const day = localDay(today);
  const puzzle = useMemo(() => puzzleForDay(playablePuzzles(puzzles), dayNumber(today)), [puzzles, today]);
  // A game played earlier today on this device comes back as it was (a finished one stays finished); a new day starts fresh.
  const [restored] = useState<PulseState | null>(() => {
    const savedHardMode = loadVialoHardMode(browserStorage(), day);
    return loadVialoSave(startVialo(puzzle?.word ?? '', savedHardMode, true), day);
  });
  const [state, setState] = useState<PulseState>(() => {
    const savedHardMode = loadVialoHardMode(browserStorage(), day);
    return restored ?? startVialo(puzzle?.word ?? '', savedHardMode, savedHardMode !== undefined);
  });
  const [text, setText] = useState('');
  const [problem, setProblem] = useState('');
  const howToPlay = useGameHelp('vialo');
  const [said, setSaid] = useState('');
  const { settings: shared, soundAllowed, update: updateShared } = useSharedGameSettings();
  const contrast = shared.highContrast;
  const [keysOnly, setKeysOnly] = useState(false);
  const [finish, setFinish] = useState<FinishStats>({ on: false });
  const [wait, setWait] = useState('');
  // The solve timer (Christian, 25 Nov 2026): starts at the first letter, stops at the final guess, pauses while the
  // tab is hidden. In memory only. Ticking re-renders once a second and only while it runs and is shown.
  const timer = useRef<SolveTimer>(newTimer());
  const [timerRunning, setTimerRunning] = useState(false);
  const [, setTick] = useState(0);
  const [solveMs, setSolveMs] = useState<number | undefined>(undefined);
  const [shareReady, setShareReady] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const shareButton = useRef<HTMLButtonElement>(null);
  const result = useRef<HTMLDivElement>(null);
  // A game that reopens already finished was reported the day it was finished, so it is not reported again.
  const reported = useRef(restored !== null && restored.status !== 'playing');
  const words = useRef<ReadonlySet<string> | undefined>(undefined);
  const busy = useRef(false);
  const onKey = useRef<(event: KeyboardEvent) => void>(() => {});

  // The physical keyboard works from anywhere on the page, not only while the hidden guess field has focus: after a tap
  // on an on-screen key focus sits on that button, where Backspace did nothing and Enter pressed the button again.
  useEffect(() => {
    const listener = (event: KeyboardEvent) => onKey.current(event);
    document.addEventListener('keydown', listener);
    return () => document.removeEventListener('keydown', listener);
  }, []);

  // "print anyway" on an unfinished game (src/islands/VialoPrint.tsx): today is already stored as not solved, so the game on
  // screen ends as lost too and cannot then be won.
  useEffect(() => {
    const forfeit = (event: Event) => {
      // Only the game of the day that was forfeited: a tab left open past midnight keeps its own day's round.
      // The shared event names its game; the older vialo-only event (the share dialog's tests still send it) names only the day.
      const detail = (event as CustomEvent<{ game?: string; day?: string }>).detail;
      if ((event.type === FORFEIT_EVENT && detail?.game !== 'vialo') || detail?.day !== day) return;
      setState((now) => (now.status === 'playing' ? { ...now, status: 'out' } : now));
    };
    // A forfeit confirmed before the game was listening is remembered on the page (printgate.ts).
    if (rememberedForfeits('vialo', day).length > 0) setState((now) => (now.status === 'playing' ? { ...now, status: 'out' } : now));
    window.addEventListener(FORFEIT_EVENT, forfeit);
    window.addEventListener(VIALO_FORFEIT_EVENT, forfeit);
    return () => {
      window.removeEventListener(FORFEIT_EVENT, forfeit);
      window.removeEventListener(VIALO_FORFEIT_EVENT, forfeit);
    };
  }, [day]);

  useEffect(() => {
    void loadWordList().then((list) => {
      words.current = list;
    });
  }, []);

  // The share card opens as soon as the game is over: opening is state, not a timer or an animation event (a timer under
  // a slow or faked clock, or an animationend that never fires, left it closed in Safari's engine). The short wait for
  // the last pill to land is a CSS entrance delay on the card (sharedialog.css), which reduced motion removes.
  useEffect(() => {
    if (shareReady) setShareOpen(true);
  }, [shareReady]);

  useRefreshOnStatsChange(shareReady, () => setFinish(finishStats(localDay(new Date()))));

  useEffect(() => {
    const onVisibility = () => {
      const now = Date.now();
      timer.current = document.hidden ? pauseTimer(timer.current, now) : resumeTimer(timer.current, now);
      setTick((n) => n + 1);
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, []);

  useEffect(() => {
    if (!timerRunning || !shared.showTimer) return;
    const id = window.setInterval(() => setTick((n) => n + 1), 1000);
    return () => window.clearInterval(id);
  }, [timerRunning, shared.showTimer]);

  useEffect(() => {
    if (state.status === 'playing') return;
    const tick = () => setWait(waitInWords(untilNextPuzzle(new Date())));
    tick();
    const timer = window.setInterval(tick, 60_000);
    return () => window.clearInterval(timer);
  }, [state.status]);

  useEffect(() => {
    if (state.status === 'playing') return;
    // The one place the clock stops: every way out of "playing" lands here (a last guess, and "print anyway" through
    // the forfeit event), so a finished board's time never keeps counting (Codex on #1229).
    if (!timer.current.stopped) {
      timer.current = stopTimer(timer.current, Date.now());
      setTimerRunning(false);
      if (state.status === 'solved' && timer.current.started) setSolveMs(timerElapsed(timer.current, Date.now()));
    }
    if (reported.current) {
      // Reopened finished: show the saved stats, without a new result card.
      if (restored && state === restored) setFinish(finishStats(localDay(new Date())));
      return;
    }
    result.current?.focus();
    reported.current = true;
    const tries = GUESSES - guessesLeft(state);
    const solved = state.status === 'solved';
    const day = localDay(today);
    const offDay = localDay(new Date()) !== day;
    reportRound({
      game: 'vialo',
      day,
      solved,
      tries,
      ...(offDay ? { offDay: true as const } : {}),
    });
    setFinish(finishStats(localDay(new Date())));
    setShareReady(true);
  }, [state.status]);

  if (!puzzle) return <p>no puzzle today.</p>;
  const marks = letterMarks(state.guesses);
  const playing = state.status === 'playing';
  const left = guessesLeft(state);
  const leftWords = `${left} of ${GUESSES} ${left === 1 ? 'guess' : 'guesses'} left`;
  const emptyRows = GUESSES - state.guesses.length - (playing ? 1 : 0);

  const submit = async (event?: FormEvent) => {
    event?.preventDefault();
    if (!playing || busy.current) return;
    busy.current = true;
    const word = cleanGuess(text);
    const list = words.current ?? (await loadWordList());
    busy.current = false;
    const why = wordProblem(state, word, list);
    if (why) {
      setProblem(why);
      setSaid(why);
      playGameCue('invalid', soundAllowed());
      return;
    }
    const next = playGuess(state, word, list);
    setState(next);
    saveVialoGuesses(next, day);
    // The row's marks are shown the moment it is accepted, so a cue for the reveal tells nothing new.
    playGameCue(next.status === 'solved' ? 'solved' : next.status === 'out' ? 'invalid' : 'place', soundAllowed());
    if (state.guesses.length === 0) {
      rememberVialoHardMode(browserStorage(), day, Boolean(next.hard));
      reportProgress({ game: 'vialo', day });
    }
    setText('');
    setProblem('');
    const last = next.guesses.at(-1)!;
    const n = guessesLeft(next);
    const end =
      next.status === 'solved'
        ? ' solved.'
        : next.status === 'out'
          ? ' out of guesses. the game is over.'
          : ` ${n} ${n === 1 ? 'guess' : 'guesses'} left.`;
    setSaid(`${guessInWords(last)}${end}`);
  };

  const type = (value: string) => {
    const clean = cleanGuess(value).slice(0, WORD_LENGTH);
    if (clean.length > 0 && !timer.current.started) {
      timer.current = startTimer(timer.current, Date.now(), !document.hidden);
      setTimerRunning(true);
    }
    if (clean.length !== text.length) playGameCue(clean.length > text.length ? 'place' : 'remove', soundAllowed());
    setText(clean);
    setProblem('');
  };

  // With "on-screen keyboard only" on, only the letter keys below type; Enter or Space on a focused key still activates it.
  onKey.current = (event) => {
    if (event.defaultPrevented || !playing || keysOnly || event.ctrlKey || event.metaKey || event.altKey) return;
    const target = event.target instanceof Element ? event.target : null;
    if (document.querySelector('dialog[open]') || target?.closest('dialog, [role="dialog"]')) return;
    // The hidden guess field already types, backspaces and submits natively (only Delete is ours there); any other
    // field is not ours.
    const guessField = target?.id === 'vialo-guess';
    if (target?.closest('input, textarea, select, [contenteditable]') && !(guessField && event.key === 'Delete')) return;
    // Only from the page itself, the board or the on-screen keys: Enter on a header, settings or other button keeps its own job.
    if (target && target !== document.body && target !== document.documentElement && !target.closest('.vialo-pack, .vialo-keys')) return;
    if (event.key === 'Backspace' || event.key === 'Delete') {
      event.preventDefault();
      type(text.slice(0, -1));
    } else if (event.key === 'Enter') {
      // Stops a focused key button from also activating, so Enter always means "submit the row".
      event.preventDefault();
      if (!event.repeat) void submit();
    } else if (/^[a-z]$/i.test(event.key)) {
      event.preventDefault();
      type(text + event.key);
    }
  };

  const keyLabel = (letter: string, mark: Mark | undefined) => (mark ? `${letter}, ${MARK_WORDS[mark]}` : letter);
  const rowClass = (row: number) => `vialo-row${row === GUESSES - 1 ? ' vialo-row-last' : ''}`;

  const hardLocked = !canSetVialoHardMode(state);
  const typedWords = text ? `typed so far: ${Array.from(text).join(' ')}.` : 'nothing typed yet.';

  return (
    <div className={`vialo${contrast ? ' vialo-contrast' : ''}`} data-testid="vialo">
      <GameHeader
        framed={framed}
        name={gameName('vialo')}
        help={howToPlay}
        helpExtra={<VialoLegend />}
        settings={
          <fieldset>
            <legend>{gameName('vialo')}</legend>
            <ul className="flex flex-col gap-3">
              <Setting
                label="hard mode"
                on={Boolean(state.hard)}
                disabled={hardLocked}
                onChange={() => setState((now) => setVialoHardMode(now, !now.hard))}
                note={
                  hardLocked
                    ? 'hard mode can change only before your first guess of the day.'
                    : 'letters shown in place or in the word must be used in every later guess.'
                }
              />
              <Setting
                label="show the timer"
                on={shared.showTimer}
                onChange={() => updateShared({ showTimer: !shared.showTimer })}
                note="a quiet time line above the board. your solve time still goes on your sticker if you hide it."
              />
              <Setting
                label="on-screen keyboard only"
                on={keysOnly}
                onChange={() => {
                  setKeysOnly((on) => !on);
                  setProblem('');
                }}
                note="only the letter keys below type, so your device keyboard stays closed."
              />
            </ul>
            <p className="mt-3 text-sm text-ink-soft">after your first accepted guess, hard mode stays set for that day. on-screen keyboard only lasts for this visit.</p>
          </fieldset>
        }
      />
      <p className="sr-only" data-testid="vialo-status">guess the {WORD_LENGTH}-letter word · {leftWords}</p>

      <p className="vialo-time" data-testid="vialo-time">
        {shared.showTimer && <span>time: {clock(timerElapsed(timer.current, Date.now()))}</span>}
      </p>

      <div className="vialo-pack-stage">
      <div className="vialo-pack-wrap" aria-hidden="true" />
      <div className="vialo-pack">
        <ol className="vialo-board" aria-label="your guesses">
          {state.guesses.map((guess, row) => (
            <li key={row} className={rowClass(row)} aria-label={`guess ${row + 1}: ${guess.word}. ${guessInWords(guess)}`}>
              {Array.from(guess.word, (letter, i) => (
                <Pocket key={i} letter={letter} mark={guess.marks[i]} />
              ))}
            </li>
          ))}
        </ol>

        {playing && keysOnly && (
          <div className={rowClass(state.guesses.length)} data-testid="vialo-typed-row">
            {columns.map((i) => (
              <Pocket key={i} letter={text[i]} typed={i < text.length} next={i === text.length} />
            ))}
            <p className="sr-only">{typedWords}</p>
          </div>
        )}

        {playing && !keysOnly && (
          <form className={rowClass(state.guesses.length)} onSubmit={(event) => void submit(event)} noValidate>
            {columns.map((i) => (
              <Pocket key={i} letter={text[i]} typed={i < text.length} next={i === text.length} />
            ))}
            <label htmlFor="vialo-guess" className="sr-only">
              your guess
            </label>
            <input
              id="vialo-guess"
              className="vialo-field"
              value={text}
              onChange={(event) => type(event.target.value)}
              maxLength={WORD_LENGTH}
              autoComplete="off"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              enterKeyHint="go"
              aria-describedby={problem ? 'vialo-problem vialo-hint' : 'vialo-hint'}
              aria-invalid={problem ? true : undefined}
            />
          </form>
        )}

        {Array.from({ length: emptyRows }, (_, i) => {
          const row = GUESSES - emptyRows + i;
          return (
            <div key={row} className={rowClass(row)} aria-hidden="true">
              {columns.map((c) => (
                <Pocket key={c} />
              ))}
            </div>
          );
        })}
      </div>
      </div>

      <p id="vialo-hint" className="sr-only">
        {keysOnly
          ? `tap the letters below to spell a ${WORD_LENGTH}-letter word, then tap enter.`
          : `type a ${WORD_LENGTH}-letter word and press enter, or tap the letters below.`}
      </p>
      {problem && (
        <p id="vialo-problem" className="mt-3 text-sm text-ink" data-testid="vialo-problem">
          {problem}
        </p>
      )}

      {playing ? (
        <div className="vialo-keys mt-6" role="group" aria-label="letters">
          {VIALO_KEY_ROWS.map((row, index) => {
            const last = index === VIALO_KEY_ROWS.length - 1;
            return (
              <div key={row} className="vialo-key-row">
                {last && (
                  <button type="button" className="vialo-key vialo-key-wide" onClick={() => void submit()}>
                    enter
                  </button>
                )}
                {Array.from(row, (letter) => {
                  const mark = marks.get(letter);
                  return (
                    <button
                      key={letter}
                      type="button"
                      className={`vialo-key${mark ? ` vialo-${mark}` : ''}`}
                      aria-label={keyLabel(letter, mark)}
                      onClick={() => type(text + letter)}
                    >
                      <span aria-hidden="true">{letter}</span>
                      {mark && (
                        <span className="vialo-key-mark" aria-hidden="true">
                          {MARK_SYMBOL[mark]}
                        </span>
                      )}
                    </button>
                  );
                })}
                {last && (
                  <button type="button" className="vialo-key vialo-key-wide" aria-label="delete" onClick={() => type(text.slice(0, -1))}>
                    <svg className="vialo-key-icon" viewBox="0 0 28 20" aria-hidden="true" focusable="false">
                      <path d="M9.5 1.5h15a2 2 0 0 1 2 2v13a2 2 0 0 1-2 2h-15a2 2 0 0 1-1.5-.7L1.6 10 8 2.2a2 2 0 0 1 1.5-.7z" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
                      <path d="M13.5 6.5l7 7m0-7l-7 7" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
                    </svg>
                  </button>
                )}
              </div>
            );
          })}
        </div>
      ) : (
        <div ref={result} tabIndex={-1} className="vialo-result mt-6" data-testid="vialo-result">
          <p className="text-lg font-medium">
            {state.status === 'solved' ? 'solved.' : 'out of guesses. the game is over.'}
          </p>
          <p className="mt-1 text-ink-soft">{vialoShareText(state, dayLabel(today))}</p>
          {solveMs !== undefined && (
            <p className="mt-1 text-ink-soft" data-testid="vialo-solve-time">
              solve time {clock(solveMs)}.
            </p>
          )}
          {shareReady && (
            <>
              <button
                ref={shareButton}
                type="button"
                className="mt-4 min-h-(--tap-min) rounded-pill bg-button px-5 py-2.5 text-on-button hover:bg-button-hover"
                onClick={() => setShareOpen(true)}
                data-testid="vialo-share-open"
              >
                share
              </button>
              <Suspense fallback={null}>
                <VialoShare
                  open={shareOpen}
                  onClose={() => {
                    setShareOpen(false);
                    focusBack(() => shareButton.current);
                  }}
                  rows={state.guesses.map((guess) => guess.marks)}
                  solved={state.status === 'solved'}
                  tries={GUESSES - guessesLeft(state)}
                  maxTries={GUESSES}
                  solveMs={solveMs}
                  date={today}
                  account={statsVisible && finish.on ? { winPercent: finish.stats.winPercent, streak: finish.stats.currentStreak } : undefined}
                  resultLine={vialoShareText(state, dayLabel(today))}
                  siteUrl={site.url}
                />
              </Suspense>
            </>
          )}

          {statsVisible && <section className="vialo-stats mt-6" aria-labelledby="vialo-stats-heading" data-testid="vialo-stats">
            <h3 id="vialo-stats-heading" className="font-semibold">
              your {gameName('vialo')} stats
            </h3>
            {finish.on ? (
              <>
                <dl className="vialo-stat-list mt-3">
                  {[
                    ['played', `${finish.stats.played}`],
                    ['win %', `${finish.stats.winPercent}`],
                    ['current streak', `${finish.stats.currentStreak}`],
                    ['longest streak', `${finish.stats.longestStreak}`],
                  ].map(([label, value]) => (
                    <div key={label} className="vialo-stat">
                      <dt className="text-sm text-ink-soft">{label}</dt>
                      <dd className="text-lg font-bold">{value}</dd>
                    </div>
                  ))}
                </dl>
                <h4 id="vialo-distribution" className="mt-4 text-sm font-semibold">
                  guesses it took
                </h4>
                <ol className="vialo-distribution mt-2" aria-labelledby="vialo-distribution">
                  {finish.stats.distribution.map((count, i) => {
                    const most = Math.max(1, ...finish.stats.distribution);
                    const mine = finish.todayRow === i + 1;
                    return (
                      <li
                        key={i}
                        className={`vialo-dist-row${mine ? ' vialo-dist-today' : ''}`}
                        data-testid={mine ? 'vialo-today-row' : undefined}
                      >
                        <span className="vialo-dist-label">{i + 1}</span>
                        <span
                          className="vialo-dist-bar"
                          style={{ '--vialo-share': count / most } as CSSProperties}
                          aria-hidden="true"
                        />
                        <span className="vialo-dist-count">
                          {count} {count === 1 ? 'day' : 'days'}
                          {mine && <strong> · today</strong>}
                        </span>
                      </li>
                    );
                  })}
                </ol>
              </>
            ) : (
              <p className="mt-2 text-sm text-ink-soft">
                this browser won't keep stats (private browsing or blocked site data), so games played, win %, streaks
                and the guesses each game took can't be shown.
              </p>
            )}
          </section>}

          <p className="mt-4 text-sm text-ink-soft" data-testid="vialo-next">
            next word in {wait}.
          </p>
          <ResultBrandMark path="/play" />
        </div>
      )}

      <p className="sr-only" aria-live="polite" aria-atomic="true" data-testid="vialo-live">
        {said}
      </p>
    </div>
  );
}
