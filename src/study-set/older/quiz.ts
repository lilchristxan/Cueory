import { quizToCsv } from '../../islands/practicequiz/csv';
import type { Quiz } from '../../islands/practicequiz/quiz';
import { GUARDED_HEADERS } from '../csv';
import { hasOwnApostrophe } from './cells';

/** The quiz CSV. `quizToCsv` guards its own cells and only misses an apostrophe that is part of the text. */
export function quizCsv(quiz: Quiz): string {
  let kept = false;
  const keep = (value: string): string => {
    if (!hasOwnApostrophe(value)) return value;
    kept = true;
    return `'${value}`;
  };
  const csv = quizToCsv({
    ...quiz,
    questions: quiz.questions.map((question) => ({
      ...question, text: keep(question.text), explanation: keep(question.explanation),
      choices: question.choices.map((choice) => ({ ...choice, text: keep(choice.text) })),
    })),
  });
  return kept ? csv.replace('\r\n', `,${GUARDED_HEADERS.quiz}\r\n`) : csv;
}
