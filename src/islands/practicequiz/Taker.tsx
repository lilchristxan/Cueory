import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { Icon, type IconName } from './icons';
import { inferType, letter, markChoice, scoreQuestion, scoreQuiz, type ChoiceMark, type Quiz } from './quiz';

const MARK_TEXT: Record<Exclude<ChoiceMark, 'none'>, { text: string; icon: IconName }> = {
  right: { text: 'Correct', icon: 'check' },
  yours: { text: 'Your answer', icon: 'close' },
  missed: { text: 'Missed', icon: 'minus' },
  wrong: { text: 'Not correct', icon: 'close' },
};

interface TakerProps {
  /** The quiz as a student sees it: blank choices already dropped. */
  quiz: Quiz;
  onEdit: () => void;
  /** What the way back says when the quiz was made from another tool's set. */
  editLabel?: string;
  /** Left out where the page has no worksheet to print. */
  onPrint?: () => void;
  /** Tells the top bar when the score screen is showing. */
  onPhase: (done: boolean) => void;
}

/** Taking the quiz: one question at a time, Check, then Next question, then the score. Nothing is stored. */
export function Taker({ quiz, onEdit, editLabel = 'Edit quiz', onPrint, onPhase }: TakerProps) {
  const [index, setIndex] = useState(0);
  const [answers, setAnswers] = useState<Record<string, string[]>>({});
  const [checked, setChecked] = useState(false);
  const [done, setDone] = useState(false);
  const [round, setRound] = useState(0);
  const heading = useRef<HTMLHeadingElement>(null);
  const group = useId();

  const question = quiz.questions[index];
  const total = quiz.questions.length;
  const picked = (question && answers[question.id]) || [];
  const multiple = question ? inferType(question) === 'multiple' : false;

  // Before paint, so the header's Edit quiz button goes in the same frame the results screen (with its own) comes in.
  useLayoutEffect(() => {
    onPhase(done);
  }, [done, onPhase]);

  // A new question or the score starts at the top: the scroll area keeps its position otherwise, which would leave the
  // new question above the screen after a long answer, or after starting from a scrolled builder.
  useEffect(() => {
    const main = heading.current?.closest<HTMLElement>('.pq-main');
    if (main) main.scrollTop = 0;
    heading.current?.focus({ preventScroll: true });
  }, [index, done, round]);

  const pick = (id: string) => {
    if (!question || checked) return;
    setAnswers((current) => {
      const now = current[question.id] ?? [];
      const next = multiple ? (now.includes(id) ? now.filter((item) => item !== id) : [...now, id]) : [id];
      return { ...current, [question.id]: next };
    });
  };

  const advance = () => {
    if (!question) return;
    if (!checked) {
      if (picked.length > 0) setChecked(true);
      return;
    }
    if (index + 1 < total) {
      setIndex(index + 1);
      setChecked(false);
    } else setDone(true);
  };

  useEffect(() => {
    if (done || !question) return;
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      // A click on a dialog's plain text leaves the focus on the page, so the key would answer the question behind it.
      if (document.querySelector('dialog[open], [role="dialog"][aria-modal="true"]')) return;
      if (event.ctrlKey || event.metaKey || event.altKey || target?.closest('[role="dialog"], input[type="text"], textarea')) return;
      if (/^[1-9]$/.test(event.key)) {
        const choice = question.choices[Number(event.key) - 1];
        if (choice) {
          event.preventDefault();
          pick(choice.id);
        }
      } else if (event.key === 'Enter' && (!target || target === document.body || target === heading.current)) {
        event.preventDefault();
        advance();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  });

  if (done) {
    const score = scoreQuiz(quiz, answers);
    return (
      <section className="pq-take pq-take-results" data-testid="pq-results">
        <div className="pq-score-card">
          <h1 ref={heading} tabIndex={-1} className="pq-score-label">Your score</h1>
          <p className="pq-score-value" data-testid="pq-score">{score.right} of {score.total}</p>
          <div className="pq-progress-row">
            <progress className="pq-progress" max={100} value={score.percent} aria-label={`Score, ${score.percent} percent`} />
            <span className="pq-progress-percent">{score.percent}%</span>
          </div>
          <div className="pq-score-actions">
            <button
              type="button"
              className="pq-button pq-button-primary pq-button-large"
              onClick={() => {
                setAnswers({});
                setIndex(0);
                setChecked(false);
                setDone(false);
                setRound(round + 1);
              }}
            >
              <Icon name="retake" />
              Retake
            </button>
            <button type="button" className="pq-button pq-button-quiet pq-button-large" onClick={onEdit}>
              <Icon name="edit" />
              {editLabel}
            </button>
            {onPrint ? (
              <button type="button" className="pq-button pq-button-quiet pq-button-large" onClick={onPrint}>
                <Icon name="print" />
                Print
              </button>
            ) : null}
          </div>
        </div>
      </section>
    );
  }

  if (!question) return null;
  const result = checked ? scoreQuestion(question, picked) : null;
  const headline = result ? (result.correct ? 'Correct.' : multiple ? `Not quite. ${result.hits} of ${result.total} correct.` : 'Not quite.') : '';

  return (
    <section className="pq-take">
      <div className="pq-progress-row">
        <progress className="pq-progress" max={total} value={index + 1} aria-label={`Question ${index + 1} of ${total}`} />
        <span className="pq-progress-text" aria-hidden="true">Question {index + 1} of {total}</span>
      </div>
      <div className="pq-take-card">
        <h1 ref={heading} tabIndex={-1} className="pq-take-question">{question.text}</h1>
        {question.image ? <img className="pq-take-picture" src={question.image} width={question.imageWidth ?? 1} height={question.imageHeight ?? 1} loading="lazy" decoding="async" alt={`Image for question ${index + 1}`} /> : null}
        <div className="pq-options" role={multiple ? 'group' : 'radiogroup'} aria-labelledby={`${group}-q`} data-testid="pq-options" data-type={multiple ? 'multiple' : 'single'}>
          <span id={`${group}-q`} className="sr-only">{multiple ? 'Select all that apply' : 'Select one answer'}</span>
          {question.choices.map((choice, c) => {
            const on = picked.includes(choice.id);
            const mark = result ? markChoice(question, choice, picked) : 'none';
            const label = mark === 'none' ? null : MARK_TEXT[mark];
            return (
              <label key={choice.id} className="pq-option" data-picked={on ? '' : undefined} data-checked={result ? '' : undefined} data-mark={mark} data-kind={multiple ? 'box' : 'dot'}>
                <input
                  className="pq-option-input"
                  type={multiple ? 'checkbox' : 'radio'}
                  name={`${group}-${question.id}`}
                  checked={on}
                  aria-disabled={checked || undefined}
                  onChange={() => pick(choice.id)}
                />
                <span className="pq-mark" aria-hidden="true">{multiple ? <Icon name="check" size={16} /> : <span className="pq-dot" />}</span>
                <span className="pq-option-letter" aria-hidden="true">{letter(c)}</span>
                <span className="pq-option-body">
                  <span className="pq-option-text">{choice.text}</span>
                  {label ? <span className="pq-option-mark"><Icon name={label.icon} size={18} />{label.text}</span> : null}
                </span>
              </label>
            );
          })}
        </div>
        {result ? (
          <div className="pq-feedback" role="status" data-testid="pq-feedback">
            <p className="pq-feedback-headline"><Icon name={result.correct ? 'check' : 'close'} />{headline}</p>
            {question.explanation.trim() ? <p className="pq-feedback-explanation">{question.explanation}</p> : null}
          </div>
        ) : null}
      </div>
      <div className="pq-take-actions">
        <button
          type="button"
          className="pq-button pq-button-primary pq-button-large"
          aria-disabled={(!checked && picked.length === 0) || undefined}
          onClick={advance}
        >
          {checked ? (
            <>
              <Icon name="right" />
              {index + 1 < total ? 'Next question' : 'See results'}
            </>
          ) : (
            'Check'
          )}
        </button>
      </div>
    </section>
  );
}
