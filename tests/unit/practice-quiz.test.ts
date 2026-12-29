import { describe, expect, it } from 'vitest';
import { csvTemplate, csvToQuestions, parseDelimited, pasteToQuestions, quizToCsv } from '../../src/islands/practicequiz/csv';
import {
  blankChoice,
  mergeImported,
  blankQuestion,
  LIMITS,
  inferType,
  keyAnswers,
  keyLetters,
  markChoice,
  moveItem,
  ready,
  scoreQuestion,
  scoreQuiz,
  shuffled,
  type Question,
  type Quiz,
} from '../../src/islands/practicequiz/quiz';

/** A question from words and the positions (1-based) of the correct choices. Neutral, study-skills style content. */
function make(text: string, choices: string[], correct: number[], explanation = ''): Question {
  return { ...blankQuestion(), text, explanation, choices: choices.map((choice, i) => ({ ...blankChoice(), text: choice, correct: correct.includes(i + 1) })) };
}

const pens = make('Which tool beats eggs?', ['Whisk', 'Ladle', 'Tongs', 'Peeler'], [1], 'A whisk adds air as it mixes.');
const strain = make('Which tools can drain water?', ['Colander', 'Spatula', 'Strainer', 'Zester'], [1, 3]);

describe('inferred question type', () => {
  it('is single-answer with one tick and select-all with two or more', () => {
    expect(inferType(pens)).toBe('single');
    expect(inferType(strain)).toBe('multiple');
    expect(inferType(make('Three', ['A', 'B', 'C'], [1, 2, 3]))).toBe('multiple');
  });

  it('counts only choices that have words, so a ticked blank choice does not make it select-all', () => {
    const q = make('Question', ['One', 'Two', ''], [1, 3]);
    expect(inferType(q)).toBe('single');
  });

  it('has no type until something is ticked: it reads as single-answer', () => {
    expect(inferType(make('Nothing ticked', ['One', 'Two'], []))).toBe('single');
  });
});

describe('scoring', () => {
  const ids = (q: Question, ...positions: number[]) => positions.map((p) => q.choices[p - 1]!.id);

  it('single answer: right only for the one correct choice', () => {
    expect(scoreQuestion(pens, ids(pens, 1)).correct).toBe(true);
    expect(scoreQuestion(pens, ids(pens, 2)).correct).toBe(false);
    expect(scoreQuestion(pens, []).correct).toBe(false);
  });

  it('select all: right only for exactly the correct set', () => {
    expect(scoreQuestion(strain, ids(strain, 1, 3)).correct).toBe(true);
    expect(scoreQuestion(strain, ids(strain, 3, 1)).correct).toBe(true);
    expect(scoreQuestion(strain, ids(strain, 1)).correct).toBe(false);
    expect(scoreQuestion(strain, ids(strain, 1, 3, 4)).correct).toBe(false);
  });

  it('reports hits for the "2 of 3 correct" message, and gives no partial credit in the score', () => {
    const soup = make('Which tools can stir soup?', ['Ladle', 'Wooden spoon', 'Spatula', 'Peeler'], [1, 2, 3]);
    const result = scoreQuestion(soup, ids(soup, 1, 3, 4));
    expect(result).toEqual({ correct: false, hits: 2, total: 3, wrong: 1 });
    const quiz: Quiz = { title: '', questions: [soup, pens] };
    expect(scoreQuiz(quiz, { [soup.id]: ids(soup, 1, 3, 4), [pens.id]: ids(pens, 1) })).toEqual({ right: 1, total: 2, percent: 50 });
  });

  it('scores 6 of 8 as 75 percent and an empty quiz as 0', () => {
    const questions = Array.from({ length: 8 }, (_, i) => make(`Question ${i + 1}`, ['Yes', 'No'], [1]));
    const answers = Object.fromEntries(questions.map((q, i) => [q.id, [q.choices[i < 6 ? 0 : 1]!.id]]));
    expect(scoreQuiz({ title: '', questions }, answers)).toEqual({ right: 6, total: 8, percent: 75 });
    expect(scoreQuiz({ title: '', questions: [] }, {})).toEqual({ right: 0, total: 0, percent: 0 });
  });

  it('marks choices after checking: text and icon, never colour alone', () => {
    const [a, b, c] = strain.choices;
    const picked = [a!.id, strain.choices[3]!.id];
    expect(markChoice(strain, a!, picked)).toBe('right');
    expect(markChoice(strain, c!, picked)).toBe('missed');
    expect(markChoice(strain, strain.choices[3]!, picked)).toBe('wrong');
    expect(markChoice(strain, b!, picked)).toBe('none');
    expect(markChoice(pens, pens.choices[0]!, [pens.choices[1]!.id])).toBe('right');
    expect(markChoice(pens, pens.choices[1]!, [pens.choices[1]!.id])).toBe('yours');
  });
});

describe('the quiz that is used', () => {
  it('leaves out untouched blank questions and blank choices', () => {
    const half = make('Half written', ['One', '', 'Two'], [1]);
    const result = ready({ title: 'Test', questions: [pens, blankQuestion(), half] });
    expect(result.problems).toEqual([]);
    expect(result.quiz.questions).toHaveLength(2);
    expect(result.quiz.questions[1]!.choices.map((c) => c.text)).toEqual(['One', 'Two']);
  });

  it('names what is missing, with the builder number of the question', () => {
    const noTick = make('No tick', ['One', 'Two'], []);
    const oneChoice = make('One choice', ['Only'], [1]);
    const noText = make('', ['One', 'Two'], [1]);
    const found = ready({ title: '', questions: [pens, noTick, oneChoice, noText] }).problems;
    expect(found.map((p) => [p.question, p.field])).toEqual([[1, 'correct'], [2, 'choices'], [3, 'text']]);
    expect(found[0]!.message).toBe('Question 2 needs a correct choice ticked.');
  });
});

describe('ordering and the answer key', () => {
  it('moves a question and ignores moves off either end', () => {
    expect(moveItem([1, 2, 3], 0, 2)).toEqual([2, 3, 1]);
    expect(moveItem([1, 2, 3], 2, 1)).toEqual([1, 3, 2]);
    expect(moveItem([1, 2, 3], 0, -1)).toEqual([1, 2, 3]);
    expect(moveItem([1, 2, 3], 2, 3)).toEqual([1, 2, 3]);
  });

  it('shuffles without losing or repeating anything, and the same random numbers give the same order', () => {
    const input = [1, 2, 3, 4, 5, 6];
    const run = () => {
      let n = 0;
      return shuffled(input, () => ((n += 0.37) % 1));
    };
    expect([...run()].sort()).toEqual(input);
    expect(run()).toEqual(run());
    expect(input).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it('writes the key as letters and words in the choice order', () => {
    expect(keyLetters(strain)).toBe('A, C');
    expect(keyAnswers(strain)).toBe('Colander, Strainer');
    expect(keyLetters(pens)).toBe('A');
  });
});

describe('CSV', () => {
  it('reads quotes, commas, doubled quotes, new lines inside quotes, CRLF and a byte order mark', () => {
    const text = '﻿a,b\r\n"one, two","say ""hi"""\r\n"line\nbreak",x\r\n';
    expect(parseDelimited(text)).toEqual([['a', 'b'], ['one, two', 'say "hi"'], ['line\nbreak', 'x']]);
  });

  it('keeps empty cells and skips blank lines', () => {
    expect(parseDelimited('a,,c\n\n,,\nd,e,\n')).toEqual([['a', '', 'c'], ['d', 'e', '']]);
  });

  it('writes the header, option columns for the longest question, and correct as numbers like 1;3', () => {
    const csv = quizToCsv({ title: 'T', questions: [pens, strain] });
    const lines = csv.trim().split('\r\n');
    expect(lines[0]).toBe('question,option 1,option 2,option 3,option 4,correct,explanation');
    expect(lines[1]).toBe('Which tool beats eggs?,Whisk,Ladle,Tongs,Peeler,1,A whisk adds air as it mixes.');
    expect(lines[2]).toBe('Which tools can drain water?,Colander,Spatula,Strainer,Zester,1;3,');
  });

  it('round trips awkward text: commas, quotes, new lines, accents and leading spaces', () => {
    const tricky = make('Which is "best", and why?\nExplain.', ['Yes, always', 'He said "no"', ' padded ', 'Café'], [2, 4], 'Because, "quotes", and\nnew lines.');
    const csv = quizToCsv({ title: '', questions: [pens, tricky, strain] });
    const back = csvToQuestions(csv);
    expect(back.skipped).toEqual([]);
    expect(back.questions.map((q) => q.text)).toEqual([pens.text, 'Which is "best", and why?\nExplain.', strain.text]);
    const second = back.questions[1]!;
    expect(second.choices.map((c) => c.text)).toEqual(['Yes, always', 'He said "no"', 'padded', 'Café']);
    expect(second.choices.map((c) => c.correct)).toEqual([false, true, false, true]);
    expect(second.explanation).toBe('Because, "quotes", and\nnew lines.');
    expect(back.questions.map(inferType)).toEqual(['single', 'multiple', 'multiple']);
  });

  it('puts an apostrophe before a cell a spreadsheet could run as a formula, and takes it off on import', () => {
    const risky = make('=1+1', ['+cmd', '-x', '@name'], [1]);
    const csv = quizToCsv({ title: '', questions: [risky] });
    expect(csv).toContain("'=1+1");
    expect(csv).toContain("'+cmd");
    const back = csvToQuestions(csv).questions[0]!;
    expect(back.text).toBe('=1+1');
    expect(back.choices.map((c) => c.text)).toEqual(['+cmd', '-x', '@name']);
  });

  it('reads headers in any case, tab or semicolon files, letters in the correct column, and a missing explanation', () => {
    const tsv = 'Question\tOption 1\tOption 2\tOption 3\tCorrect\nPick one\tAlpha\tBeta\tGamma\tb\n';
    const result = csvToQuestions(tsv);
    expect(result.questions[0]!.choices.map((c) => c.correct)).toEqual([false, true, false]);
    const semi = csvToQuestions('question;option 1;option 2;correct\nPick;Alpha;Beta;1;\n');
    expect(semi.questions).toHaveLength(1);
  });

  it('skips a row with no correct answer, fewer than two choices or no question, and says why', () => {
    const csv = ['question,option 1,option 2,option 3,correct', 'Fine,A,B,C,2', 'No answer,A,B,C,', 'Out of range,A,B,C,7', 'Too few,A,,,1', ',A,B,C,1'].join('\n');
    const result = csvToQuestions(csv);
    expect(result.questions).toHaveLength(1);
    expect(result.skipped.map((s) => [s.row, s.reason])).toEqual([
      [3, 'Not imported: no correct answer.'],
      [4, 'Not imported: a correct answer points to a blank choice.'],
      [5, 'Not imported: needs at least two choices.'],
      [6, 'Not imported: no question.'],
    ]);
    expect(result.items).toHaveLength(5);
  });

  it('skips a row whose correct column also names a blank or missing option, so the key never changes quietly', () => {
    const csv = ['question,option 1,option 2,option 3,correct', 'Blank third,A,B,,1;3', 'Past the end,A,B,C,1;4', 'Both filled,A,B,,1;2'].join('\n');
    const result = csvToQuestions(csv);
    expect(result.skipped.map((s) => [s.row, s.question, s.reason])).toEqual([
      [2, 'Blank third', 'Not imported: a correct answer points to a blank choice.'],
      [3, 'Past the end', 'Not imported: a correct answer points to a blank choice.'],
    ]);
    expect(result.questions).toHaveLength(1);
    expect(result.questions[0]!.choices).toMatchObject([{ text: 'A', correct: true }, { text: 'B', correct: true }]);
  });

  it('uses the option numbers in the file even when an option in the middle is blank', () => {
    const result = csvToQuestions('question,option 1,option 2,option 3,correct\nGap,A,,C,3\n');
    expect(result.questions[0]!.choices).toMatchObject([{ text: 'A', correct: false }, { text: 'C', correct: true }]);
  });

  it('refuses a file with no header, no question column, or too large', () => {
    expect(csvToQuestions('').error).toBe('This file has no questions.');
    expect(csvToQuestions('a,b\n1,2').error).toBe('The first row needs a "question" column.');
    expect(csvToQuestions('question,correct\nx,1').error).toMatch(/option 1/);
    expect(csvToQuestions(`question,option 1,option 2,correct\n${'x'.repeat(1_000_001)}`).error).toBe('This file is too large.');
  });

  it('rejects rows whose text is over the limits', () => {
    const long = 'x'.repeat(501);
    const result = csvToQuestions(`question,option 1,option 2,correct\n${long},A,B,1\n`);
    expect(result.questions).toEqual([]);
    expect(result.skipped[0]!.reason).toMatch(/over 500/);
  });

  it('gives a template that imports cleanly', () => {
    const result = csvToQuestions(csvTemplate());
    expect(result.skipped).toEqual([]);
    expect(result.questions).toHaveLength(2);
  });
});

describe('pasted text', () => {
  const text = 'Which tool beats eggs?\n*Whisk\nLadle\nTongs\nPeeler\n\nWhich tools can drain water?\n*Colander\nSpatula\n*Strainer\nZester\n\nWhich tool flips food?\nSpatula\nTongs';

  it('reads blocks, stars for the correct choices, and flags a block with none', () => {
    const result = pasteToQuestions(text);
    expect(result.questions.map((q) => q.text)).toEqual(['Which tool beats eggs?', 'Which tools can drain water?']);
    expect(result.questions.map(inferType)).toEqual(['single', 'multiple']);
    expect(result.skipped).toEqual([{ row: 3, question: 'Which tool flips food?', reason: 'Not imported: no correct answer.' }]);
    expect(result.items.map((item) => Boolean(item.question))).toEqual([true, true, false]);
  });

  it('handles Windows line endings and extra blank lines', () => {
    const result = pasteToQuestions(text.replace(/\n/g, '\r\n').replace('\r\n\r\n', '\r\n\r\n\r\n'));
    expect(result.questions).toHaveLength(2);
  });
});

describe('importing into a nearly full quiz', () => {
  it('returns every valid question from a file or paste over the limit, so the excess is counted', () => {
    const count = LIMITS.questions + 1;
    const csv = ['question,option 1,option 2,correct', ...Array.from({ length: count }, (_, i) => `Q${i},A,B,1`)].join('\n');
    const fromCsv = csvToQuestions(csv);
    expect(fromCsv.questions).toHaveLength(count);
    expect(mergeImported({ title: '', questions: [blankQuestion()] }, fromCsv.questions)).toMatchObject({ left: 1 });
    const pasted = pasteToQuestions(Array.from({ length: count }, (_, i) => `Q${i}\n*A\nB`).join('\n\n'));
    expect(pasted.questions).toHaveLength(count);
    expect(mergeImported({ title: '', questions: [blankQuestion()] }, pasted.questions).left).toBe(1);
  });

  const many = (count: number) => Array.from({ length: count }, () => ({ ...blankQuestion(), text: 'Q' }));
  it('adds what fits and counts what was left out', () => {
    const quiz = { title: 'T', questions: many(LIMITS.questions - 1) };
    const result = mergeImported(quiz, many(3));
    expect(result.added).toHaveLength(1);
    expect(result.left).toBe(2);
    expect(result.quiz.questions).toHaveLength(LIMITS.questions);
  });
  it('adds nothing to a full quiz', () => {
    const result = mergeImported({ title: 'T', questions: many(LIMITS.questions) }, many(2));
    expect(result.added).toEqual([]);
    expect(result.left).toBe(2);
  });
});
