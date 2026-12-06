import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { attachResumeLifecycle, clearResume, readResume, saveResume, type ResumeDraft, type ResumeSnapshot } from '../scripts/resume';
import { browserStorage } from '../scripts/storage';
import ResumePrompt from './ResumePrompt';
import { ReadAloudButton } from './QuestionParts';
import {
  coverWords,
  firstUnmarked,
  isCovered,
  isDone,
  isRoundOver,
  mark,
  markOf,
  nextActive,
  nextRound,
  parseSet,
  readingOrder,
  resultWords,
  reveal,
  showsText,
  start,
  summary,
  type Label,
  type LabelItState,
  type LabelSet,
  type Mark,
  type Mode,
} from './labelit';

interface Props {
  set: LabelSet;
}

const primaryButton = 'min-h-11 rounded-pill bg-button px-5 py-2.5 text-on-button hover:bg-button-hover';
const secondaryButton = 'min-h-11 rounded-pill border border-control px-5 py-2.5 text-ink';

const markWords: Record<Mark, string> = { know: 'Know it', learning: 'Still learning' };
const LABEL_PAGE = '/learn/study-skills/label-it';

/** Only submitted marks survive a reload. Round metadata distinguishes earlier know-it marks from this round's. */
function labelDraft(state: LabelItState, set: LabelSet): ResumeDraft {
  const ids = readingOrder(set.labels).map(label => label.id);
  const next = ids.findIndex(id => !state.known.includes(id) && !markOf(state, id));
  const itemIndex = next < 0 ? ids.length - 1 : next;
  return {
    tool: 'label-it', page: LABEL_PAGE, module: set.id, step: `round-${state.roundNumber}`,
    itemIndex, itemId: ids[itemIndex], totalItems: ids.length, timer: null,
    phase: isDone(state) ? 'results' : 'working',
    answers: Object.fromEntries([
      ...state.known.map(id => [id, { mark: 'know', round: 'earlier' }]),
      ...state.round.filter(id => markOf(state, id)).map(id => [id, { mark: markOf(state, id)!, round: 'current' }]),
    ]),
  };
}

/** Refuse stale or altered saves. Never restore label text or anything that was merely uncovered. */
function restoreLabels(snapshot: ResumeSnapshot, set: LabelSet): LabelItState | null {
  if (snapshot.tool !== 'label-it' || snapshot.page !== LABEL_PAGE || snapshot.module !== set.id ||
      snapshot.totalItems !== set.labels.length || snapshot.timer !== null) return null;
  const match = /^round-([1-9]\d*)$/.exec(snapshot.step ?? '');
  const roundNumber = match ? Number(match[1]) : 0;
  if (!Number.isSafeInteger(roundNumber) || roundNumber < 1) return null;
  const ids = readingOrder(set.labels).map(label => label.id);
  const known: string[] = [];
  const marks: [string, Mark][] = [];
  for (const [id, value] of Object.entries(snapshot.answers)) {
    if (!ids.includes(id) || !value || typeof value !== 'object' || Array.isArray(value) ||
        Object.keys(value).length !== 2 || !('mark' in value) || !('round' in value)) return null;
    if (value.mark !== 'know' && value.mark !== 'learning') return null;
    if (value.round === 'earlier' && value.mark === 'know' && roundNumber > 1) known.push(id);
    else if (value.round === 'current') marks.push([id, value.mark]);
    else return null;
  }
  const state: LabelItState = {
    round: ids.filter(id => !known.includes(id)), known: ids.filter(id => known.includes(id)),
    marks: Object.fromEntries(marks), revealed: ids.filter(id => marks.some(([marked]) => marked === id)), roundNumber,
  };
  if (!state.round.length) return null;
  const draft = labelDraft(state, set);
  return draft.itemIndex === snapshot.itemIndex && draft.itemId === snapshot.itemId && draft.phase === snapshot.phase ? state : null;
}

/** A tick, so a selected choice never depends on color alone. */
function TickIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className="size-4 shrink-0" fill="none" stroke="currentColor" strokeWidth={2.5}>
      <path d="M4 12.5 L9.5 18 L20 6" />
    </svg>
  );
}

/**
 * Where a cover sits, as CSS for one axis. The button is centred on its box and never smaller than 44 px, so a tiny
 * label is still easy to tap, but it is kept inside the image: a small box at an edge gets a target that starts or
 * ends at that edge instead of hanging over it (and scrolling a 320 px page sideways).
 */
/** The smallest tap target, 44 px: eleven steps of the spacing token, the same size as Tailwind's min-h-11. */
const MIN_TARGET = 'calc(var(--spacing) * 11)';

export function coverAxis(start: number, length: number): { offset: string; size: string } {
  const size = `max(${MIN_TARGET}, ${length}%)`;
  return { offset: `clamp(0px, calc(${start + length / 2}% - ${size} / 2), calc(100% - ${size}))`, size };
}

/**
 * The cover's position, set through React's style property. The browser applies it through the CSSOM, which our
 * content security policy allows; a server-rendered style="" attribute would be blocked, so the board is only ever
 * rendered in the browser.
 */
function coverPlace(label: Label) {
  const x = coverAxis(label.x, label.w);
  const y = coverAxis(label.y, label.h);
  return { left: x.offset, top: y.offset, width: x.size, height: y.size };
}


const MODES: { value: Mode; name: string }[] = [
  { value: 'all', name: 'Hide all, guess one' },
  { value: 'one', name: 'Hide one, guess one' },
];

function Board({ set }: Props) {
  const ordered = readingOrder(set.labels);
  const total = ordered.length;
  const numberOf = new Map(ordered.map((l, i) => [l.id, i + 1]));
  const [state, setState] = useState<LabelItState>(() => start(set));
  const [mode, setMode] = useState<Mode>('all');
  const [picked, setPicked] = useState<string | undefined>(undefined);
  const [resumePending, setResumePending] = useState(() => readResume(browserStorage())?.page === LABEL_PAGE);
  const latestDraft = useRef<ResumeDraft | null>(null);
  useEffect(() => attachResumeLifecycle(browserStorage(), () => latestDraft.current), []);
  const [said, setSaid] = useState('');
  const [focusRequest, setFocusRequest] = useState(0);
  const statusRef = useRef<HTMLDivElement>(null);
  const resultRef = useRef<HTMLDivElement>(null);
  const firstMark = useRef<HTMLButtonElement>(null);
  const showButton = useRef<HTMLButtonElement>(null);
  const masks = useRef(new Map<string, HTMLButtonElement>());
  const pendingFocus = useRef<'mark' | 'show' | 'result' | undefined>(undefined);

  // The asked mask: the one the student jumped to, else the first one without a mark.
  const roundOver = isRoundOver(state);
  const active = roundOver ? undefined : picked && state.round.includes(picked) ? picked : firstUnmarked(state);
  const activeLabel = ordered.find(l => l.id === active);
  const activeShown = active !== undefined && !isCovered(state, active);

  useLayoutEffect(() => {
    const target = pendingFocus.current;
    pendingFocus.current = undefined;
    if (target === 'mark') firstMark.current?.focus();
    else if (target === 'show') showButton.current?.focus();
    else if (target === 'result') resultRef.current?.focus();
  });

  // A new round moves keyboard focus to the top of the board; revealing and marking leave focus where it is.
  useEffect(() => {
    if (focusRequest > 0) statusRef.current?.focus();
  }, [focusRequest]);

  const saveState = (next: LabelItState) => {
    const draft = labelDraft(next, set);
    latestDraft.current = draft;
    saveResume(browserStorage(), draft);
    setState(next);
  };

  const doReveal = (label: Label, viaShow: boolean) => {
    if (!isCovered(state, label.id)) return;
    // Revealing alone is not an answer and must not create a saved session.
    setState(reveal(state, label.id));
    if (viaShow) pendingFocus.current = 'mark';
    setSaid(`${coverWords(numberOf.get(label.id)!, total, label, true)}.`);
  };

  const doMark = (value: Mark) => {
    if (!activeLabel || !activeShown) return;
    const next = mark(state, activeLabel.id, value);
    saveState(next);
    const upcoming = nextActive(next, activeLabel.id);
    setPicked(upcoming);
    if (isRoundOver(next)) {
      pendingFocus.current = 'result';
      setSaid(`${activeLabel.text}: ${markWords[value]}. ${resultWords(next, total)}.`);
    } else {
      pendingFocus.current = 'show';
      setSaid(`${activeLabel.text}: ${markWords[value]}. Next: label ${numberOf.get(upcoming!)} of ${total}.`);
    }
  };

  const onMask = (label: Label) => {
    if (!state.round.includes(label.id)) return;
    if (label.id !== active) {
      setPicked(label.id);
      setSaid(`Label ${numberOf.get(label.id)} of ${total} is next.`);
    } else doReveal(label, false);
  };

  const newRound = (next: LabelItState, words: string) => {
    saveState(next);
    setPicked(undefined);
    setSaid(words);
    setFocusRequest((n) => n + 1);
  };

  const restart = () => {
    latestDraft.current = null;
    clearResume(browserStorage());
    setResumePending(false);
    setState(start(set));
    setPicked(undefined);
    setSaid('Starting over. Every label is hidden.');
    setFocusRequest(n => n + 1);
  };

  const continueSaved = (snapshot: ResumeSnapshot) => {
    const restored = restoreLabels(snapshot, set);
    if (!restored) { restart(); return; }
    setResumePending(false);
    newRound(restored, 'Your marked labels are back.');
  };

  // Space or Enter shows the asked mask; 1 and 2 mark it. Only when no button or link has focus, so they keep their own.
  const onKey = useRef<(event: KeyboardEvent) => void>(() => {});
  onKey.current = (event) => {
    if (resumePending || event.altKey || event.ctrlKey || event.metaKey) return;
    if ((event.target as HTMLElement | null)?.closest?.('button, a, input, select, textarea, [role="dialog"]')) return;
    if (!activeLabel) return;
    if ((event.key === ' ' || event.key === 'Enter') && !activeShown) {
      event.preventDefault();
      doReveal(activeLabel, true);
    } else if (activeShown && (event.key === '1' || event.key === '2')) {
      event.preventDefault();
      doMark(event.key === '1' ? 'learning' : 'know');
    }
  };
  useEffect(() => {
    const handler = (event: KeyboardEvent) => onKey.current(event);
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, []);

  // Number keys on a focused mask or the Show / mark buttons are not caught above, so handle 1 and 2 on the board too.
  const onBoardKey = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement;
    if (activeLabel && activeShown && (event.key === '1' || event.key === '2') && target.closest('button')) {
      event.preventDefault();
      doMark(event.key === '1' ? 'learning' : 'know');
      return;
    }
    const arrows: Record<string, number> = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };
    if (!(event.key in arrows) || !target.hasAttribute('data-mask')) return;
    const ids = ordered.map(l => l.id).filter(id => masks.current.has(id));
    const at = Number(target.getAttribute('data-mask')) - 1;
    if (!(at >= 0 && at < ids.length)) return;
    event.preventDefault();
    masks.current.get(ids[(at + arrows[event.key] + ids.length) % ids.length])?.focus();
  };

  const tally = summary(state);
  const done = isDone(state);

  return (
    <div data-testid="labelit">
      <ResumePrompt page={LABEL_PAGE} onContinue={continueSaved} onStartOver={restart} />
      <div inert={resumePending} data-testid="labelit-session" onKeyDown={onBoardKey}>
        <div ref={statusRef} tabIndex={-1} className="flex flex-wrap items-center justify-between gap-3">
          <div role="group" aria-label="Mode" className="flex flex-wrap gap-2">
            {MODES.map(({ value, name }) => (
              <button
                key={value}
                type="button"
                aria-pressed={mode === value}
                onClick={() => setMode(value)}
                className={`flex min-h-11 items-center gap-1.5 rounded-pill border px-4 py-2 text-sm ${
                  mode === value ? 'border-ink bg-surface font-medium text-ink' : 'border-control text-ink'
                }`}
              >
                {mode === value && <TickIcon />}
                {name}
              </button>
            ))}
          </div>
          <p className="text-sm text-ink-soft" data-testid="labelit-status">
            {`${roundOver ? state.round.length : state.round.indexOf(active!) + 1} of ${state.round.length}`}
          </p>
          <ReadAloudButton text={activeLabel ? `${activeLabel.text}. ${activeShown ? 'choose whether you know it or are still learning.' : 'show the label.'}` : 'label it practice'} />
        </div>

        <figure className="mt-stack">
          <div className="relative">
            <img
              src={set.image.src}
              alt={set.image.alt}
              width={set.image.width}
              height={set.image.height}
              className="block h-auto w-full rounded-md"
            />
            <ul aria-label="Labels on the image">
              {ordered.map((label) => {
                const number = numberOf.get(label.id)!;
                const shown = roundOver || showsText(state, mode, active, label.id);
                const asked = label.id === active;
                const inRound = state.round.includes(label.id);
                return (
                  <li key={label.id}>
                    <button
                      type="button"
                      ref={(element) => {
                        if (element) masks.current.set(label.id, element);
                        else masks.current.delete(label.id);
                      }}
                      data-mask={number}
                      style={coverPlace(label)}
                      onClick={() => onMask(label)}
                      // aria-disabled rather than disabled: a mask keeps keyboard focus.
                      aria-disabled={!inRound || undefined}
                      aria-current={asked || undefined}
                      aria-label={
                        inRound
                          ? coverWords(number, total, label, shown)
                          : `${coverWords(number, total, label, true)}, known`
                      }
                      data-testid={`cover-${number}`}
                      data-state={shown ? 'shown' : asked ? 'asked' : 'hidden'}
                      className={`absolute flex items-center justify-center overflow-hidden rounded-sm text-xs font-medium sm:text-sm md:text-base ${
                        shown
                          ? 'border-2 border-control bg-surface text-ink'
                          : asked
                            ? 'border-4 border-page bg-button text-lg text-on-button outline outline-4 outline-ink'
                            : 'border border-page bg-button text-on-button'
                      } ${asked && shown ? 'outline outline-4 outline-ink' : ''}`}
                    >
                      {shown ? label.text : asked ? <span aria-hidden="true">?</span> : null}
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
          <figcaption className="mt-2 text-sm text-ink-soft">{set.image.credit}</figcaption>
        </figure>

        {!roundOver && activeLabel && (
          <div className="mt-stack flex flex-wrap gap-3" data-testid="labelit-actions">
            {!activeShown ? (
              <button ref={showButton} type="button" onClick={() => doReveal(activeLabel, true)} className={primaryButton}>
                Show
              </button>
            ) : (
              <>
                <button ref={firstMark} type="button" onClick={() => doMark('learning')} aria-keyshortcuts="1" className={secondaryButton}>
                  Still learning <kbd aria-hidden="true" className="ml-1 text-ink-soft">1</kbd>
                </button>
                <button type="button" onClick={() => doMark('know')} aria-keyshortcuts="2" className={primaryButton}>
                  Know it <kbd aria-hidden="true" className="ml-1 opacity-80">2</kbd>
                </button>
              </>
            )}
          </div>
        )}

        {roundOver && (
          <div ref={resultRef} tabIndex={-1} className="mt-stack" data-testid="labelit-result">
            <p className="text-lg">{resultWords(state, total)}</p>
            <div className="mt-3 flex flex-wrap gap-3">
              {!done && (
                <button
                  type="button"
                  onClick={() => newRound(nextRound(state), `Round ${state.roundNumber + 1}: ${tally.learning} to study.`)}
                  className={primaryButton}
                >
                  Study the ones I missed
                </button>
              )}
              <button type="button" onClick={restart} className={done ? primaryButton : secondaryButton}>
                Again
              </button>
            </div>
          </div>
        )}

        <p className="sr-only" aria-live="polite" aria-atomic="true" data-testid="labelit-live">
          {said}
        </p>
      </div>
    </div>
  );
}

/** A key that changes whenever the set's content changes, so a new set starts on a fresh board. */
const setKey = (set: LabelSet) => JSON.stringify(set);

/**
 * Label it (ROADMAP Task 4c), image occlusion: solid masks cover the labels on a diagram. One mask is asked at a time.
 * The student reveals it, then marks it "Know it" or "Still learning"; the next round asks only the missed ones.
 * A hidden label's text is never in the page, not even for screen readers.
 *
 * A different set remounts the board (via `key`) before it renders, so a new set always starts fully covered.
 * Pages should use LabelItFromUrl below rather than passing `set` as an Astro prop: Astro writes island props into the
 * page's HTML, and `set` holds every label's text.
 */
export default function LabelItBoard({ set }: Props) {
  let parsed: LabelSet;
  try {
    parsed = parseSet(set);
  } catch {
    return <p role="alert">This diagram could not be loaded. Please try again later.</p>;
  }
  return <Board key={setKey(parsed)} set={parsed} />;
}

/** Only our own site's paths, so a page can't point the board at another site. */
const isOwnPath = (src: string) => /^\/(?!\/)[\w\-./]+\.json$/.test(src);

/**
 * The way pages mount label it: the page passes only the address of the set's JSON file, so no label text is in the
 * page's HTML or the island's props. The file is fetched from our own site after the page loads (the CSP's
 * connect-src 'self' allows it), checked with parseSet, then shown fully covered. Wire with client:only="react".
 */
export function LabelItFromUrl({ src }: { src: string }) {
  const [loaded, setLoaded] = useState<{ src: string; set: LabelSet } | 'failed' | undefined>(undefined);

  useEffect(() => {
    if (!isOwnPath(src)) {
      setLoaded('failed');
      return;
    }
    let cancelled = false;
    setLoaded(undefined);
    fetch(src, { credentials: 'same-origin' })
      .then((response) => (response.ok ? response.json() : Promise.reject(new Error(String(response.status)))))
      .then((data: unknown) => {
        if (!cancelled) setLoaded({ src, set: parseSet(data) });
      })
      .catch(() => {
        if (!cancelled) setLoaded('failed');
      });
    return () => {
      cancelled = true;
    };
  }, [src]);

  if (loaded === 'failed') return <p role="alert">This diagram could not be loaded. Please try again later.</p>;
  if (!loaded || loaded.src !== src) return <p role="status" className="text-sm text-ink-soft">Loading the diagram…</p>;
  return <LabelItBoard set={loaded.set} />;
}
