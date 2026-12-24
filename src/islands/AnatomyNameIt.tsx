/**
 * "name it" while a question is running: the caption under the model, the line of blanks (or four names), the feedback
 * and the few buttons. The model, the view remote and the rest of the lab stay in AnatomyLab; this is only the answer
 * area. All names arrive from the lab's own data, none is written here.
 */
import { useEffect, useRef, type KeyboardEvent, type ReactNode } from 'react';
import {
  letterSlots,
  recallPosition,
  recallSettled,
  type AnswerWay,
  type RecallState,
} from './anatomyrecall';

export interface NameItProps {
  recall: RecallState;
  names: ReadonlyMap<string, string>;
  typed: string;
  /** The ways this question can be answered; the student's choice is `way` (always one of these). */
  ways: readonly AnswerWay[];
  way: AnswerWay;
  alone: boolean;
  onWay: (way: AnswerWay) => void;
  onTyped: (value: string) => void;
  onSubmit: () => void;
  onChoose: (id: string) => void;
  onShow: () => void;
  onNext: () => void;
  onAgain: () => void;
  onAlone: () => void;
  onStop: () => void;
}

const WAY_WORDS: Record<AnswerWay, string> = { type: 'Type it', choose: 'Four choices' };

type IconName = 'type' | 'choose' | 'check' | 'show' | 'alone' | 'next' | 'stop' | 'again';

/** The answer area's buttons are icons (Christian, 2026-11-28); each is named for screen readers and shows its name on hover or focus. */
function Icon({ name }: { name: IconName }) {
  const paths: Record<IconName, ReactNode> = {
    // a line of blanks with a letter on it
    type: <><path d="M4 18h4M10 18h4M16 18h4" /><path d="M5 13l3-8 3 8M6.2 10.5h3.6" /></>,
    // four boxes
    choose: <><rect x="4" y="4" width="7" height="7" rx="1.5" /><rect x="13" y="4" width="7" height="7" rx="1.5" /><rect x="4" y="13" width="7" height="7" rx="1.5" /><rect x="13" y="13" width="7" height="7" rx="1.5" /></>,
    check: <path d="M5 12.5l4.5 4.5L19 7.5" />,
    // an eye
    show: <><path d="M3 12s3.5-6 9-6 9 6 9 6-3.5 6-9 6-9-6-9-6z" /><circle cx="12" cy="12" r="2.5" /></>,
    // one thing in a frame
    alone: <><path d="M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3" /><circle cx="12" cy="12" r="3" /></>,
    next: <path d="M5 12h14M13 6l6 6-6 6" />,
    stop: <path d="M6 6l12 12M18 6L6 18" />,
    again: <><path d="M4 12a8 8 0 1 0 2.6-5.9" /><path d="M4 4v4.5h4.5" /></>,
  };
  return (
    <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      {paths[name]}
    </svg>
  );
}

export function NameItStage({
  recall, names, typed, ways, way, alone, onWay, onTyped, onSubmit, onChoose, onShow, onNext, onAgain, onAlone, onStop,
}: NameItProps) {
  const input = useRef<HTMLInputElement>(null);
  const nextButton = useRef<HTMLButtonElement>(null);
  const target = recall.target;
  const official = target ? (names.get(target) ?? target) : '';
  const settled = recallSettled(recall);
  const { number, total } = recallPosition(recall);
  const slots = target ? letterSlots(official, typed, recall.feedback?.kind === 'shown') : [];
  const slotTotal = slots.flat().length;
  const slotsFilled = slots.flat().filter((slot) => slot.from !== 'empty').length;

  // A new question, or the switch back to typing, puts the keyboard on the line. A phone is left alone: the keyboard
  // would cover the model, so the student taps the line when ready.
  useEffect(() => {
    if (!target || way !== 'type') return;
    if (window.matchMedia('(pointer: coarse)').matches) return;
    input.current?.focus({ preventScroll: true });
  }, [target, way]);
  // Picking from names: once settled, the keyboard goes to "next" so Enter carries on.
  useEffect(() => {
    if (settled && way === 'choose') nextButton.current?.focus({ preventScroll: true });
  }, [settled, way]);

  const onKey = (event: KeyboardEvent<HTMLInputElement>) => {
    // The question is settled: Enter carries on to the next one, as it would on the "next" button.
    if (event.key === 'Enter' && settled) {
      event.preventDefault();
      onNext();
    }
  };

  if (!target) {
    return (
      <section aria-label="Name it question" className="lab-nameit space-y-3 text-center" data-testid="anatomy-nameit">
        <p className="lab-cap" data-testid="anatomy-nameit-count">Name it · {total} / {total}</p>
        <p className="text-ink" role="status">Round done: every structure in this round has been asked.</p>
        <div className="flex flex-wrap justify-center gap-2">
          <button type="button" className="lab-btn lab-round lab-tip" aria-label="Start again" disabled={recall.pool.length === 0} onClick={onAgain}>
            <Icon name="again" /><span className="lab-tip-text" aria-hidden="true">Start again</span>
          </button>
          <button type="button" className="lab-btn lab-round lab-tip" aria-label="Stop name it" onClick={onStop}>
            <Icon name="stop" /><span className="lab-tip-text" aria-hidden="true">Stop name it</span>
          </button>
        </div>
      </section>
    );
  }

  return (
    <section aria-label="Name it question" className="lab-nameit space-y-3 text-center" data-testid="anatomy-nameit">
      <p className="lab-cap" data-testid="anatomy-nameit-count">Name it · {number} / {total}</p>
      <p className="sr-only">Which structure is highlighted? It is drawn solid, and the rest see-through.</p>

      {ways.length > 1 && (
        <div className="flex justify-center gap-2" role="group" aria-label="How to answer">
          {ways.map((choice) => (
            <button key={choice} type="button" className="lab-btn lab-round lab-tip" aria-label={WAY_WORDS[choice]} aria-pressed={way === choice} onClick={() => onWay(choice)}>
              <Icon name={choice} /><span className="lab-tip-text" aria-hidden="true">{WAY_WORDS[choice]}</span>
            </button>
          ))}
        </div>
      )}

      {way === 'type' ? (
        <form onSubmit={(event) => { event.preventDefault(); if (!settled) onSubmit(); }}>
          <div className="lab-letters" data-testid="anatomy-nameit-letters" data-state={recall.feedback?.kind ?? 'asking'}>
            <label htmlFor="anatomy-nameit-typed" className="sr-only">Type its name</label>
            <input
              ref={input}
              id="anatomy-nameit-typed"
              type="text"
              className="lab-letters-input"
              value={typed}
              autoComplete="off"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              enterKeyHint="go"
              maxLength={200}
              readOnly={settled}
              aria-describedby="anatomy-nameit-progress"
              onChange={(event) => onTyped(event.target.value)}
              onKeyDown={onKey}
              data-testid="anatomy-nameit-input"
            />
            {slots.map((word, w) => (
              <span key={w} className="lab-slot-word" aria-hidden="true">
                {word.map((slot, i) => (
                  <span
                    key={i}
                    className="lab-slot w-(--lab-nameit-slot-small) text-(length:--lab-nameit-letter-small) sm:w-(--lab-nameit-slot) sm:text-(length:--lab-nameit-letter)"
                    data-from={slot.from}
                    data-current={slot.current && !settled ? '' : undefined}
                  >
                    {slot.letter}
                  </span>
                ))}
              </span>
            ))}
          </div>
          <p id="anatomy-nameit-progress" className="sr-only">
            {settled ? `The name is ${official}.` : `${slotsFilled} of ${slotTotal} letters. Press Enter to check.`}
          </p>
        </form>
      ) : (
        <fieldset className="m-0 min-w-0 border-0 p-0">
          <legend className="sr-only">Pick its name</legend>
          <div className="mx-auto grid max-w-2xl grid-cols-1 gap-2 sm:grid-cols-2">
            {recall.choices.map((id) => {
              const isTarget = settled && id === target;
              const isWrongPick = recall.feedback?.kind === 'wrong' && recall.feedback.how === 'picked'
                && recall.feedback.answer === (names.get(id) ?? id);
              return (
                <button
                  key={id}
                  type="button"
                  className="lab-choice"
                  data-mark={isTarget ? 'right' : isWrongPick ? 'wrong' : undefined}
                  disabled={settled}
                  onClick={() => onChoose(id)}
                >
                  {isTarget && <span aria-hidden="true">✓ </span>}
                  {isWrongPick && <span aria-hidden="true">✗ </span>}
                  {names.get(id) ?? id}
                  {isTarget && <span className="sr-only"> (the answer)</span>}
                  {isWrongPick && <span className="sr-only"> (not this one)</span>}
                </button>
              );
            })}
          </div>
        </fieldset>
      )}

      <div aria-live="polite" className="min-h-6 text-sm">
        {recall.feedback?.kind === 'right' && (
          <p className="text-ink" data-feedback="right"><span aria-hidden="true">✓ </span>right: {official}.</p>
        )}
        {recall.feedback?.kind === 'wrong' && (
          <p className="text-ink" data-feedback="wrong">
            <span aria-hidden="true">✗ </span>Not this one: {recall.feedback.how === 'typed' ? 'You typed' : 'You picked'} {recall.feedback.answer}. Try again, or choose show me.
          </p>
        )}
        {recall.feedback?.kind === 'shown' && <p className="text-ink" data-feedback="shown">It is: {official}.</p>}
      </div>

      <div className="flex flex-wrap justify-center gap-2">
        {way === 'type' && (
          <button type="button" className="lab-btn lab-round lab-tip" aria-label="Check" disabled={settled || typed.trim() === ''} onClick={onSubmit}>
            <Icon name="check" /><span className="lab-tip-text" aria-hidden="true">Check</span>
          </button>
        )}
        <button type="button" className="lab-btn lab-round lab-tip" aria-label="Show me" disabled={settled} onClick={onShow}>
          <Icon name="show" /><span className="lab-tip-text" aria-hidden="true">Show me</span>
        </button>
        <button type="button" className="lab-btn lab-round lab-tip" aria-label="See it alone" aria-pressed={alone} onClick={onAlone}>
          <Icon name="alone" /><span className="lab-tip-text" aria-hidden="true">See it alone</span>
        </button>
        <button ref={nextButton} type="button" className="lab-btn lab-round lab-tip" aria-label="Next" onClick={onNext}>
          <Icon name="next" /><span className="lab-tip-text" aria-hidden="true">Next</span>
        </button>
        <button type="button" className="lab-btn lab-round lab-tip" aria-label="Stop name it" onClick={onStop}>
          <Icon name="stop" /><span className="lab-tip-text" aria-hidden="true">Stop name it</span>
        </button>
      </div>
    </section>
  );
}
