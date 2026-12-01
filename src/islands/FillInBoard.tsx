import { useEffect, useId, useRef, useState } from 'react';
import { AlmostMark, CrossMark, DrawnCheck, KeyboardIcon, ListIcon } from './StudyIcons';
import { attachResumeLifecycle, clearResume, readResume, saveResume, type ResumeDraft, type ResumeSnapshot } from '../scripts/resume';
import { browserStorage } from '../scripts/storage';
import ResumePrompt from './ResumePrompt';
import QuestionBoard from './QuestionBoard';
import { BoxFlagContext, CrossOutButton, IconButton, QuestionActions, useChoiceShortcuts } from './QuestionParts';
import { NO_CROSS_OUTS, clearCrossOut, pickShortcut, toggleCrossOut, type CrossedOut } from './crossout';
import { questionSpeech } from './readaloud';
import {
  answerCurrent, blankOptions, boundTyped, currentIndex, encodeFillInAttempt, isCheckKey, nextItem,
  normalizeAnswer, parseItems, parseSavedFillInAttempt, sentenceParts, showHint,
  MAX_TYPED, startFillIn, summary, type FillInItem, type FillInState,
} from './fillin';

/** `page` is this page's own address, for the saved place (Task 300: every lesson has its own fill-in page). */
interface Props { items: FillInItem[]; page?: string }

const FILL_IN_PAGE = '/learn/study-skills/fill-in';

/** Sample content IDs can themselves reveal the blank's answer. Store opaque positions instead. */
const itemKey = (index: number) => `item-${index}`;
type Attempts = Record<string, string[]>;
const HINT_KEY = 'hint';

/** The open item has a hint showing and no answer checked since. */
function openHint(state: FillInState): boolean {
  return !state.done && state.hinted && state.result === null && currentIndex(state) !== undefined;
}

/** The resume format keeps at most 50 entries per item (`answerValue` in src/scripts/resume.ts). */
const MAX_HISTORY = 50;

/**
 * Add one submission to an item's history. A close answer leaves the item open, so the close tries in a row before
 * it matter to replay only while the item is still open: when a right or wrong answer ends that try, they are dropped,
 * and while it stays open only the latest close try is kept (it carries the typed text and the hint flag). The
 * history is then one entry per finished round plus at most one open close try, so earlier rounds are never evicted.
 */
function appendAttempt(history: readonly string[], entry: string, previousWasClose: boolean): string[] {
  const kept = previousWasClose ? history.slice(0, -1) : [...history];
  return [...kept, entry];
}

/** Save only submitted text, a small input-kind marker, and whether a hint was used. */
function fillInDraft(items: readonly FillInItem[], state: FillInState, attempts: Attempts, moves: number, page: string): ResumeDraft | null {
  if (!items.length) return null;
  const index = currentIndex(state) ?? items.length - 1;
  return {
    tool: 'fill-in', page, step: `advance-${moves}`,
    itemIndex: index, ...(state.done ? {} : { itemId: itemKey(index) }),
    totalItems: items.length,
    answers: {
      ...Object.fromEntries(Object.entries(attempts).map(([key, entries]) => [key, [...entries]])),
      format: 'v2',
      // A hint taken before any answer on the open item: kept so a reload can't drop the repeat round it costs.
      ...(openHint(state) ? { [HINT_KEY]: itemKey(index) } : {}),
    },
    timer: null, phase: state.done ? 'results' : 'working',
  };
}

/**
 * Replay only the student's submissions through the exact rules used when saved. Never
 * trust a saved verdict, sentence, answer key, item ID or arbitrary engine state.
 * Multiple attempts on the same item also support close spelling and later rounds.
 */
function restoreFillIn(items: readonly FillInItem[], snapshot: ResumeSnapshot, page: string): {
  state: FillInState; typed: string; attempts: Attempts; moves: number;
} | null {
  if (snapshot.tool !== 'fill-in' || snapshot.page !== page || snapshot.module !== undefined ||
      snapshot.timer !== null || !items.length || snapshot.totalItems !== items.length) return null;
  const marker = /^advance-(0|[1-9]\d*)$/.exec(snapshot.step ?? '');
  if (!marker) return null;
  const moves = Number(marker[1]);
  if (!Number.isSafeInteger(moves) || moves > 2000) return null;

  const attempts: Attempts = {};
  const format = snapshot.answers.format;
  if (format !== undefined && format !== 'v2') return null;
  const oldSnapshot = format === undefined;
  let count = 0;
  let pendingHint: string | undefined;
  for (const [key, submitted] of Object.entries(snapshot.answers)) {
    if (key === 'format') continue;
    if (key === HINT_KEY) {
      if (typeof submitted !== 'string' || !/^item-(0|[1-9]\d*)$/.test(submitted)) return null;
      pendingHint = submitted;
      continue;
    }
    const match = /^item-(0|[1-9]\d*)$/.exec(key);
    if (!match || Number(match[1]) >= items.length || !Array.isArray(submitted)) return null;
    const entries: string[] = [];
    for (const raw of submitted) {
      const parsed = parseSavedFillInAttempt(raw, oldSnapshot);
      if (!parsed) return null;
      entries.push(parsed.stored);
      if (++count > 1000) return null;
    }
    if (!entries.length) return null;
    attempts[key] = entries;
  }

  let state = startFillIn(items);
  const used = new Map<string, number>();
  let advancesLeft = moves;
  let typed = '';
  let operations = 0;
  while (!state.done && ++operations <= 3000) {
    const current = currentIndex(state);
    if (current === undefined) return null;
    const key = itemKey(current);
    const entries = attempts[key] ?? [];
    let offset = used.get(key) ?? 0;
    while (offset < entries.length && state.result !== 'right' && state.result !== 'wrong') {
      const attempt = parseSavedFillInAttempt(entries[offset++]!);
      if (!attempt) return null;
      if (attempt.hinted) state = showHint(state);
      const checked = answerCurrent(state, items, attempt.text, attempt.kind);
      if (checked === state) return null;
      state = checked;
      typed = attempt.text;
    }
    used.set(key, offset);
    if (advancesLeft === 0) break;
    if (state.result !== 'right' && state.result !== 'wrong') return null;
    state = nextItem(state);
    advancesLeft--;
    typed = '';
  }
  if (operations > 3000 || advancesLeft !== 0) return null;
  if (Object.entries(attempts).some(([key, entries]) => used.get(key) !== entries.length)) return null;
  if (pendingHint !== undefined) {
    const current = currentIndex(state);
    if (state.done || current === undefined || itemKey(current) !== pendingHint ||
        state.result === 'right' || state.result === 'wrong') return null;
    if (!state.hinted || state.result !== null) state = showHint(state);
  }
  const expected = fillInDraft(items, state, attempts, moves, page);
  if (!expected || expected.itemIndex !== snapshot.itemIndex || expected.itemId !== snapshot.itemId ||
      expected.phase !== snapshot.phase) return null;
  return { state, typed, attempts, moves };
}

/** The key starts a fresh session when a parent replaces the items. */
export default function FillInBoard(props: Props) {
  // The page keeps its footer flag in every state (loading, ready, complete), so the board's box adds none.
  return (
    <BoxFlagContext.Provider value={false}>
      <Session key={JSON.stringify(props.items)} items={props.items} page={props.page ?? FILL_IN_PAGE} />
    </BoxFlagContext.Provider>
  );
}

function Session({ items: suppliedItems, page = FILL_IN_PAGE }: Props) {
  const [items] = useState(() => parseItems(suppliedItems));
  const [state, setState] = useState(() => startFillIn(items));
  const [typed, setTyped] = useState('');
  const [crossed, setCrossed] = useState<CrossedOut>(NO_CROSS_OUTS);
  const [inputMode, setInputMode] = useState<'dropdown' | 'type'>('dropdown');
  const [focusInput, setFocusInput] = useState(0);
  const [resumePending, setResumePending] = useState(() => {
    const saved = readResume(browserStorage());
    return saved?.tool === 'fill-in' && saved.page === page;
  });
  // An empty answer is explained, not silently refused: the message is text (not colour), tied to the field with
  // aria-describedby and aria-invalid, and announced through the always-present live region below.
  const [problem, setProblem] = useState('');
  const attempts = useRef<Attempts>({});
  // The item whose last saved entry is a close try that is still open (a hint in between doesn't close it).
  const openClose = useRef<string | null>(null);
  const moves = useRef(0);
  const latestDraft = useRef<ResumeDraft | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const choices = useRef<HTMLDivElement>(null);
  const nextButton = useRef<HTMLButtonElement>(null);
  const end = useRef<HTMLDivElement>(null);
  // Read by the focus effect without re-running it: switching between choosing and typing must not move focus by itself.
  const inputModeRef = useRef(inputMode);
  const id = useId();
  const index = currentIndex(state);
  const item = index === undefined ? undefined : items[index];
  const parts = item ? sentenceParts(item.sentence) : undefined;
  const answered = state.result === 'right' || state.result === 'wrong';

  // Extract all other answers across the deck as fallback distractors
  const allAnswers = items
    .map((it) => {
      try {
        return sentenceParts(it.sentence).answer;
      } catch {
        return '';
      }
    })
    .filter(Boolean);

  const options = parts && item
    ? blankOptions(parts.answer, item.distractors, allAnswers, (index ?? 0) + state.roundNumber * 7)
    : [];

  // A resumed free-text attempt may not be one of the dropdown's options.
  // In dropdown mode, check is disabled until an option is picked. In typed mode, check stays on.
  const canSubmit = inputMode === 'type' || options.includes(typed);

  // Each item starts with no strike-outs.
  const itemSignature = `${state.roundNumber}-${state.pos}`;
  useEffect(() => { setCrossed(NO_CROSS_OUTS); }, [itemSignature]);
  const pickOption = (option: string) => {
    setTyped(option);
    setProblem('');
    setCrossed((previous) => clearCrossOut(previous, option));
  };
  useChoiceShortcuts(options.length, inputMode === 'dropdown' && !answered && !state.done && !resumePending, ({ kind, index: at }) => {
    const option = options[at];
    if (option === undefined) return;
    if (kind === 'pick') pickOption(option);
    else if (typed !== option) setCrossed((previous) => toggleCrossOut(previous, option));
  });

  // Do not overwrite a different mode's save merely by visiting this page.
  useEffect(() => attachResumeLifecycle(browserStorage(), () => latestDraft.current), []);

  inputModeRef.current = inputMode;
  useEffect(() => {
    if (state.done) end.current?.focus();
    else if (answered) nextButton.current?.focus();
    else if (focusInput > 0) {
      if (inputModeRef.current === 'type') input.current?.focus();
      else {
        // The chosen answer, or the first one when none is chosen yet (arrow keys move within the group).
        const group = choices.current;
        (group?.querySelector<HTMLInputElement>('input:checked') ?? group?.querySelector<HTMLInputElement>('input'))?.focus();
      }
    }
  }, [answered, focusInput, state.done]);

  const persist = (next: FillInState) => {
    const draft = fillInDraft(items, next, attempts.current, moves.current, page);
    if (!draft) return;
    if (Object.values(attempts.current).some((entries) => entries.length > MAX_HISTORY)) {
      // Too many rounds on one item to save in a form replay can trust: stop saving rather than keep a broken save.
      latestDraft.current = null;
      clearResume(browserStorage());
      return;
    }
    latestDraft.current = draft;
    saveResume(browserStorage(), draft);
  };

  const check = () => {
    if (inputMode === 'type' && normalizeAnswer(typed) === '') {
      setProblem('type an answer first, or look at the card again.');
      input.current?.focus();
      return;
    }
    setProblem('');
    // Check exactly the text that will be saved, so a resumed replay reaches the same verdict.
    const submitted = boundTyped(typed);
    if (index === undefined || !parts || !canSubmit || answered) return;
    const kind = inputMode === 'dropdown' ? 'choice' : 'typed';
    const next = answerCurrent(state, items, submitted, kind);
    if (next === state) return;
    const key = itemKey(index);
    attempts.current = {
      ...attempts.current,
      [key]: appendAttempt(attempts.current[key] ?? [], encodeFillInAttempt(submitted, state.hinted, kind), openClose.current === key),
    };
    openClose.current = next.result === 'close' ? key : null;
    if (submitted !== typed) setTyped(submitted);
    setState(next);
    persist(next);
    if (next.result === 'close') setFocusInput((request) => request + 1);
  };

  const hint = () => {
    setProblem('');
    const next = showHint(state);
    setState(next);
    if (next !== state) persist(next);
    setFocusInput((request) => request + 1);
  };

  const advance = () => {
    const next = nextItem(state);
    if (next === state) return;
    moves.current++;
    setState(next);
    persist(next);
    setTyped('');
    setProblem('');
    setFocusInput((request) => request + 1);
  };

  const startOver = () => {
    attempts.current = {};
    openClose.current = null;
    moves.current = 0;
    latestDraft.current = null;
    clearResume(browserStorage());
    setState(startFillIn(items));
    setTyped('');
    setProblem('');
    setResumePending(false);
    setFocusInput((request) => request + 1);
  };

  const continueSaved = (snapshot: ResumeSnapshot) => {
    const saved = restoreFillIn(items, snapshot, page);
    if (!saved) {
      startOver();
      return;
    }
    attempts.current = saved.attempts;
    openClose.current = saved.state.result === 'close' && saved.state.done === false
      ? itemKey(currentIndex(saved.state) ?? -1) : null;
    moves.current = saved.moves;
    latestDraft.current = fillInDraft(items, saved.state, saved.attempts, saved.moves, page);
    setState(saved.state);
    setTyped(saved.typed);
    setProblem('');
    setResumePending(false);
    setFocusInput((request) => request + 1);
  };

  const hintMessage = parts && state.hinted ? `starts with ${Array.from(parts.answer.trim())[0]?.toLowerCase() ?? ''}.` : '';
  const resultMessage = state.result === 'right'
    ? state.hinted ? "right. you'll see this one again because you used a hint." : 'right.'
    : state.result === 'close' ? 'almost. check the spelling.'
      : state.result === 'wrong' && parts ? `the word was ${parts.answer}.` : '';
  const message = resultMessage || hintMessage;
  const previous = items.flatMap((_, position) =>
    (attempts.current[itemKey(position)] ?? []).map((attempt, n) => ({
      key: `${position}-${n}`, position: position + 1, word: attempt.slice(2),
    })));

  return (
    <QuestionBoard>
    <div className="text-ink" data-question-scope>
      <ResumePrompt page={page} onContinue={continueSaved} onStartOver={startOver} />
      <div inert={resumePending} data-testid="fill-in-session">
        {state.done ? (
          <div ref={end} tabIndex={-1}>
            <p className="text-lg font-medium">{summary(state)}</p>
          </div>
        ) : item && parts ? (
          <>
            <div className="rounded-xl border border-line bg-page p-5 sm:p-8" data-testid="fill-in-box">
            <p className="sr-only">
              round {state.roundNumber} · item {state.pos + 1} of {state.round.length}
            </p>
            <p className="text-sm text-ink-soft" aria-hidden="true">{state.pos + 1}/{state.round.length}</p>
            <p id={`${id}-sentence`} className="mt-4 text-xl">
              {parts.before}
              <span aria-hidden="true" className="border-b border-control px-3">_____</span>
              <span className="sr-only">blank</span>
              {parts.after}
            </p>

            <div className="mt-6">
              <div className="flex items-center justify-between">
                {inputMode === 'dropdown' ? (
                  <span id={`${id}-label`} className="sr-only">the missing word</span>
                ) : (
                  <label htmlFor={`${id}-answer`} className="sr-only">the missing word</label>
                )}
                <button
                  type="button"
                  aria-label={inputMode === 'dropdown' ? 'type instead' : 'choose from options'}
                  className="press ms-auto inline-flex size-(--tap-min) shrink-0 items-center justify-center rounded-pill border border-control text-ink hover:bg-surface"
                  onClick={() => {
                    // The choices can only submit one of their visible options. Do not retain
                    // an unseen free-text answer when changing back to dropdown mode.
                    if (inputMode === 'type' && typed !== '' && !options.includes(typed)) {
                      setTyped('');
                    }
                    setProblem('');
                    setInputMode(inputMode === 'dropdown' ? 'type' : 'dropdown');
                    // Once the item is answered the only next step is "next"; do not pull focus off this button.
                    if (!answered) setFocusInput((req) => req + 1);
                  }}
                >
                  {inputMode === 'dropdown' ? <KeyboardIcon /> : <ListIcon />}
                </button>
              </div>

              {inputMode === 'dropdown' ? (
                // Radio buttons, not a native <select>: WebKit reports a style-src-attr CSP violation for every <select>
                // (probe #862, tests/e2e/csp-element-probe.spec.ts), and the site's CSP stays strict.
                <div
                  ref={choices}
                  role="radiogroup"
                  aria-labelledby={`${id}-label`}
                  aria-describedby={message ? `${id}-sentence ${id}-message` : `${id}-sentence`}
                  className="mt-2 grid gap-2"
                >
                  {options.map((option, optIdx) => (
                    <div key={`${option}-${optIdx}`} className={`flex min-w-0 items-center gap-2${crossed.has(option) ? ' choice-crossed' : ''}`}>
                    <label
                      className="flex min-h-11 min-w-0 flex-1 cursor-pointer items-center gap-3 rounded-md border border-control bg-surface px-4 py-2.5 text-ink has-checked:border-ink has-checked:inset-ring-1 has-checked:inset-ring-ink has-disabled:cursor-default"
                    >
                      <input
                        type="radio"
                        name={`${id}-answer`}
                        value={option}
                        checked={typed === option}
                        disabled={answered}
                        aria-keyshortcuts={pickShortcut(optIdx)}
                        onChange={() => pickOption(option)}
                        onKeyDown={(event) => {
                          if (event.key === 'Enter') {
                            event.preventDefault();
                            check();
                          }
                        }}
                        // Drawn from tokens rather than the browser's radio, so the chosen dot stays full ink once the
                        // choices are disabled after "check" (a disabled native radio turns grey, worst in Evening).
                        className="size-6 shrink-0 cursor-pointer appearance-none rounded-full border-2 border-control bg-surface checked:border-ink checked:bg-ink checked:inset-ring-4 checked:inset-ring-surface disabled:cursor-default forced-colors:appearance-auto"
                      />
                      <span className="choice-text min-w-0 wrap-anywhere">{option}</span>
                      {crossed.has(option) && <span className="sr-only"> (crossed out)</span>}
                    </label>
                    {!answered && (
                      <CrossOutButton index={optIdx} crossed={crossed.has(option)} disabled={typed === option}
                        onToggle={() => setCrossed((previous) => toggleCrossOut(previous, option))} />
                    )}
                    </div>
                  ))}
                </div>
              ) : (
                <input
                  ref={input}
                  id={`${id}-answer`}
                  value={typed}
                  readOnly={answered}
                  aria-invalid={problem ? true : undefined}
                  // The sentence describes the field, so moving to the next item reads the new sentence too (Codex on #56).
                  aria-describedby={problem ? `${id}-problem` : message ? `${id}-sentence ${id}-message` : `${id}-sentence`}
                  maxLength={MAX_TYPED}
                  onChange={(event) => {
                    setTyped(boundTyped(event.currentTarget.value));
                    setProblem('');
                  }}
                  onKeyDown={(event) => {
                    // Not while an input method is still composing the word (Codex on #56).
                    if (isCheckKey({ key: event.key, isComposing: event.nativeEvent.isComposing, keyCode: event.keyCode })) {
                      event.preventDefault();
                      check();
                    }
                  }}
                  className="mt-2 min-h-11 w-full rounded-md border border-control bg-surface px-4 py-2.5 text-ink"
                  autoComplete="off"
                />
              )}
            </div>

            <p id={`${id}-problem`} role="alert" className="mt-2 text-sm text-ink" data-testid="answer-problem">
              {problem && <><span className="font-medium">problem:</span> {problem}</>}
            </p>

            <p id={`${id}-message`} className="mt-4 flex min-h-6 items-start gap-2" aria-live="polite" aria-atomic="true">
              {/* An icon beside the words, so right and wrong never rest on color. A right answer's words are only for a screen reader. */}
              {state.result && (
                <span key={`${state.pos}-${state.result}-${previous.length}`} aria-hidden="true" className={`mt-0.5 inline-flex ${state.result === 'wrong' ? 'study-shake' : 'study-pop'}`}>
                  {state.result === 'right' ? <DrawnCheck className="size-6" /> : state.result === 'close' ? <AlmostMark /> : <CrossMark />}
                </span>
              )}
              <span className={state.result === 'right' ? 'sr-only' : undefined}>{message}</span>
            </p>

            <QuestionActions speech={questionSpeech(`${parts.before} blank ${parts.after}`, inputMode === 'dropdown' ? options : [])}>
              {answered ? (
                <IconButton primary buttonRef={nextButton} icon="next" label="next" onClick={advance} />
              ) : (
                <>
                  <IconButton icon="hint" label="hint" disabled={state.hinted} onClick={hint} />
                  <IconButton primary icon="check" label="check" disabled={!canSubmit} onClick={check} />
                </>
              )}
            </QuestionActions>
          </div>
          </>
        ) : null}

        {previous.length > 0 && (
          <section className="mt-6" aria-labelledby={`${id}-submitted`}>
            <h2 id={`${id}-submitted`} className="sr-only">your submitted answers</h2>
            <ol className="mt-2 space-y-1 text-sm text-ink-soft">
              {previous.map(({ key, position, word }) => (
                <li key={key}>item {position}: {word}</li>
              ))}
            </ol>
          </section>
        )}
      </div>
    </div>
    </QuestionBoard>
  );
}
