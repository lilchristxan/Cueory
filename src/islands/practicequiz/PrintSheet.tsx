import { inferType, keyAnswers, keyLetters, letter, type Quiz } from './quiz';

export interface PrintOptions {
  showAnswers: boolean;
  shuffle: boolean;
  nameDate: boolean;
}

export const defaultPrintOptions: PrintOptions = { showAnswers: true, shuffle: false, nameDate: true };

interface Props {
  /** The quiz in the order to print (already shuffled when asked) with blank choices dropped. */
  quiz: Quiz;
  options: PrintOptions;
}

function SheetHead({ title, nameDate }: { title: string; nameDate: boolean }) {
  return (
    <div className="pq-sheet-head">
      <span className="pq-sheet-logo" aria-hidden="true" />
      <span className="pq-sheet-title">{title}</span>
      {nameDate ? (
        <span className="pq-sheet-fill">
          Name<span className="pq-sheet-line pq-sheet-line-name" />
          <span className="pq-sheet-gap" />
          Date<span className="pq-sheet-line pq-sheet-line-date" />
        </span>
      ) : null}
    </div>
  );
}

/**
 * The worksheet that prints: the questions, then (when asked) the answer key on its own last page. It is part of the
 * page but shown only on paper (practice-quiz.css). A one-answer question has round boxes and a select-all question has
 * square ones, so the paper shows the type too.
 */
export function PrintSheet({ quiz, options }: Props) {
  const title = quiz.title.trim() || 'Practice quiz';
  return (
    <div className="pq-sheet" data-testid="pq-sheet" data-pq-sheet>
      <section className="pq-sheet-questions" data-testid="pq-sheet-questions">
        <SheetHead title={title} nameDate={options.nameDate} />
        <ol className="pq-sheet-list">
          {quiz.questions.map((question, index) => (
            <li key={question.id} className="pq-sheet-question">
              <p className="pq-sheet-q">
                <span className="pq-sheet-n">{index + 1}.</span> {question.text}
              </p>
              {question.image ? <img className="pq-sheet-picture" src={question.image} width={question.imageWidth ?? 1} height={question.imageHeight ?? 1} loading="eager" data-image-priority="print" alt="" /> : null}
              <ul className="pq-sheet-choices" data-type={inferType(question)}>
                {question.choices.map((choice, c) => (
                  <li key={choice.id} className="pq-sheet-choice">
                    <span className="pq-sheet-box" aria-hidden="true" />
                    <span className="pq-sheet-letter">{letter(c)}</span>
                    <span>{choice.text}</span>
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ol>
      </section>
      {options.showAnswers ? (
        <section className="pq-sheet-key" data-testid="pq-sheet-key" aria-label="Answer key">
          <SheetHead title={title} nameDate={false} />
          <h2 className="pq-sheet-key-title">Answer key</h2>
          <ol className="pq-sheet-key-list">
            {quiz.questions.map((question, index) => (
              <li key={question.id} className="pq-sheet-key-row">
                <span className="pq-sheet-key-n">{index + 1}</span>
                <span className="pq-sheet-key-letters">{keyLetters(question)}</span>
                <span>{keyAnswers(question)}</span>
              </li>
            ))}
          </ol>
        </section>
      ) : null}
    </div>
  );
}
