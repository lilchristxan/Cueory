import { useEffect, useRef, useState } from 'react';
import { blanksOf, checkAnswer, flatText, type Line, type Score } from './model';
import { Icon } from './icons';
import { TopBar } from './TopBar';

interface Props {
  title: string;
  lines: Line[];
  onExit: () => void;
  /** Left out where the page has no worksheet to print. */
  onPrint?: () => void;
}

/** Practising: one line at a time, each blank is a box to type in. Check marks every box with a word as well as a border, then Next. */
export function Practice({ title, lines, onExit, onPrint }: Props) {
  const [round, setRound] = useState(0);
  const [index, setIndex] = useState(0);
  const [answers, setAnswers] = useState<string[]>([]);
  const [checked, setChecked] = useState<boolean[] | null>(null);
  const [outcomes, setOutcomes] = useState<boolean[][]>([]);
  const first = useRef<HTMLInputElement>(null);
  const next = useRef<HTMLButtonElement>(null);
  const results = useRef<HTMLHeadingElement>(null);
  const line = lines[index];
  const blanks = line ? blanksOf(line) : [];
  const finished = index >= lines.length;

  // Each new line puts focus in its first box; Finish unmounts the button that had focus, so focus moves to the Results
  // heading and a keyboard or screen reader student keeps their place and hears the score next.
  useEffect(() => {
    if (finished) results.current?.focus();
    else first.current?.focus();
  }, [index, round, finished]);

  const check = () => {
    if (checked || !line) return;
    const result = blanks.map((blank, i) => checkAnswer(blank, answers[i] ?? ''));
    setChecked(result);
    setOutcomes((previous) => [...previous.slice(0, index), result]);
    requestAnimationFrame(() => next.current?.focus());
  };

  const advance = () => {
    if (!checked) return;
    setIndex(index + 1);
    setAnswers([]);
    setChecked(null);
  };

  const restart = () => {
    setRound(round + 1);
    setIndex(0);
    setAnswers([]);
    setChecked(null);
    setOutcomes([]);
  };

  if (finished) {
    const score: Score = { correct: outcomes.flat().filter(Boolean).length, total: outcomes.flat().length };
    return (
      <>
        <TopBar
          back={{ label: 'Back to editing', onClick: onExit }}
          crumb={title}
          right={<button type="button" className="fi-icon-button" aria-label="Close" onClick={onExit}><Icon name="close" /></button>}
        />
        <main className="fi-stage" aria-labelledby="fi-results-title">
          <div className="fi-card fi-results">
            <h1 id="fi-results-title" ref={results} className="fi-results-title" tabIndex={-1}>Results</h1>
            <p className="fi-score" data-testid="fi-score">{score.correct} of {score.total} correct</p>
            <ul className="fi-feedback">
              {lines.map((each, lineIndex) => (
                <li key={each.id} className="fi-results-line">
                  <span className="fi-results-text">{flatText(each)}</span>
                  <ul className="fi-feedback">
                    {blanksOf(each).map((blank, blankIndex) => {
                      const right = outcomes[lineIndex]?.[blankIndex] ?? false;
                      return (
                        <li key={`${blank.word}-${blankIndex}`} className="fi-feedback-row">
                          <span className="fi-badge" data-right={right ? '' : undefined}><Icon name={right ? 'check' : 'close'} size={18} /></span>
                          <span className="fi-feedback-text">{right ? <><b>Correct</b> {blank.word}</> : <><b>Not quite</b>. The answer is {blank.word}.</>}</span>
                        </li>
                      );
                    })}
                  </ul>
                </li>
              ))}
            </ul>
          </div>
          <div className="fi-actions">
            <button type="button" className="fi-button fi-button-quiet" onClick={onExit}>Back to editing</button>
            <button type="button" className="fi-button fi-button-primary fi-button-wide" onClick={restart}>Practice again</button>
          </div>
        </main>
      </>
    );
  }

  let blankNumber = 0;
  const body = line!.segs.map((seg, i) => {
    if (seg.kind === 'text') return <span key={i}>{seg.text}</span>;
    const n = blankNumber;
    blankNumber += 1;
    const right = checked?.[n];
    return (
      <span key={i} className="fi-answer" data-ch={Math.max(5, seg.word.length + 2)} data-state={checked ? (right ? 'right' : 'wrong') : undefined} ref={setWidth(seg.word.length)}>
        <label className="sr-only" htmlFor={`fi-b${round}-${index}-${n}`}>Blank {n + 1}</label>
        <input
          ref={n === 0 ? first : undefined}
          id={`fi-b${round}-${index}-${n}`}
          className="fi-answer-input"
          value={answers[n] ?? ''}
          readOnly={Boolean(checked)}
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
          onChange={(event) => setAnswers((previous) => Object.assign([...previous], { [n]: event.target.value }))}
          onKeyDown={(event) => {
            if (event.key !== 'Enter') return;
            event.preventDefault();
            if (checked) advance();
            else check();
          }}
        />
        {checked ? <span className="fi-answer-mark"><Icon name={right ? 'check' : 'close'} size={20} /></span> : null}
      </span>
    );
  });

  return (
    <>
      <TopBar
        back={{ label: 'Back to editing', onClick: onExit }}
        crumb={title}
        right={
          <>
            {onPrint ? <button type="button" className="fi-button fi-button-quiet fi-print-trigger" aria-label="Print" onClick={onPrint}><Icon name="print" /><span className="fi-trigger-text">Print</span></button> : null}
            <span className="fi-count">{index + 1} of {lines.length}</span>
            <button type="button" className="fi-icon-button" aria-label="Close" onClick={onExit}><Icon name="close" /></button>
          </>
        }
      />
      <main className="fi-stage" aria-label="Practice">
        <h1 className="sr-only">Practice</h1>
        <div className="fi-card fi-practice">
          <div className="fi-practice-line">{body}</div>
          <div role="status">
            {checked ? (
              <ul className="fi-feedback fi-feedback-top">
                {blanks.map((blank, n) => (
                  <li key={n} className="fi-feedback-row">
                    <span className="fi-badge" data-right={checked[n] ? '' : undefined}><Icon name={checked[n] ? 'check' : 'close'} size={18} /></span>
                    <span className="fi-feedback-text">{checked[n] ? <><b>Correct</b> {blank.word}</> : <><b>Not quite</b>. The answer is {blank.word}.</>}</span>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        </div>
        <div className="fi-actions">
          <button type="button" className="fi-button fi-button-quiet" aria-disabled={checked ? 'true' : undefined} onClick={check}>Check</button>
          <button ref={next} type="button" className="fi-button fi-button-primary fi-button-wide" aria-disabled={checked ? undefined : 'true'} onClick={advance}>{index + 1 >= lines.length ? 'Finish' : 'Next'}</button>
        </div>
      </main>
    </>
  );
}

/** The width of an answer box follows the length of its word; the number goes in as a custom property (the content security policy allows the style object). */
function setWidth(length: number) {
  return (el: HTMLElement | null) => {
    el?.style.setProperty('--fi-ch', String(Math.max(5, length + 2)));
  };
}
