import { quizToCsv } from '../../islands/practicequiz/csv';
import type { Quiz } from '../../islands/practicequiz/quiz';
import { keepApostrophe } from './cells';

/** The quiz CSV. `quizToCsv` guards its own cells. */
export function quizCsv(quiz: Quiz): string {
  return quizToCsv({
    ...quiz,
    questions: quiz.questions.map((question) => ({
      ...question, text: keepApostrophe(question.text), explanation: keepApostrophe(question.explanation),
      choices: question.choices.map((choice) => ({ ...choice, text: keepApostrophe(choice.text) })),
    })),
  });
}
