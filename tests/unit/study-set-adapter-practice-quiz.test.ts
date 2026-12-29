import { describe, expect, it } from 'vitest';
import { csvTemplate, csvToQuestions, quizToCsv } from '../../src/islands/practicequiz/csv';
import { blankChoice, blankQuestion, blankQuiz, inferType, playable, ready, scoreQuestion, type Question, type Quiz } from '../../src/islands/practicequiz/quiz';
import { quizToSet, setToQuiz, type QuizQuestion } from '../../src/study-set/adapters/practice-quiz';
import type { Asset, McqItem, StudySet, TermItem } from '../../src/study-set/types';
import { validate } from '../../src/study-set/validate';

const now = '2026-12-18T17:00:00Z';
const info = { id: 'set-quiz-test', now };
const viaFile = (set: StudySet): StudySet => JSON.parse(JSON.stringify(set)) as StudySet;
const templateQuiz = (): Quiz => ({ title: 'Kitchen tools', questions: csvToQuestions(csvTemplate()).questions });
const question = (text: string, choices: Array<[string, boolean]>, more: Partial<QuizQuestion> = {}): Question => ({
  ...blankQuestion(), text, choices: choices.map(([words, correct]) => ({ ...blankChoice(correct), text: words })), ...more,
});
const quizOf = (...questions: Question[]): Quiz => ({ title: 'Foods', questions });
const items = (set: StudySet): McqItem[] => set.items as McqItem[];
/** Everything about a quiz except the choice ids, which the quiz makes up again in every tab. */
const withoutChoiceIds = (quiz: Quiz) => ({ ...quiz, questions: quiz.questions.map((q) => ({ ...q, choices: q.choices.map(({ text, correct }) => ({ text, correct })) })) });
const picture: Asset = { id: 'img1', kind: 'image', path: '/learn/house.svg', alt: 'A house', width: 800, height: 600, credit: 'Sample credit' };

describe('the practice quiz template', () => {
  it('writes exactly these items', () => {
    const quiz = templateQuiz();
    const { set, picturesLeftOut } = quizToSet(quiz, info);
    expect(picturesLeftOut).toEqual([]);
    expect(validate(set)).toEqual([]);
    expect('ext' in set).toBe(false);
    const common = { kind: 'mcq', status: 'draft', tags: [], sourceIds: [], created: now, updated: now, choiceRationales: {} };
    expect(set.items).toStrictEqual([
      {
        ...common, id: quiz.questions[0]!.id, stem: 'Which tool beats eggs?', answerType: 'single', answer: ['a'], rationale: 'A whisk adds air as it mixes.',
        choices: [{ id: 'a', text: 'Whisk' }, { id: 'b', text: 'Ladle' }, { id: 'c', text: 'Tongs' }, { id: 'd', text: 'Peeler' }],
      },
      {
        ...common, id: quiz.questions[1]!.id, stem: 'Which tools can drain water?', answerType: 'multiple', answer: ['a', 'c'], rationale: 'Both have holes that let water through.',
        choices: [{ id: 'a', text: 'Colander' }, { id: 'b', text: 'Spatula' }, { id: 'c', text: 'Strainer' }, { id: 'd', text: 'Zester' }],
      },
    ]);
  });
  it('comes back with its title, ids, choices, ticks and explanations, and as the same CSV', () => {
    const quiz = templateQuiz();
    const before = structuredClone(quiz);
    const view = setToQuiz(viaFile(quizToSet(quiz, info).set));
    expect(withoutChoiceIds(view.quiz)).toStrictEqual(withoutChoiceIds(quiz));
    expect(view.skipped).toEqual([]);
    expect(quizToCsv(view.quiz)).toBe(quizToCsv(quiz));
    expect(ready(view.quiz).problems).toEqual([]);
    expect(quiz).toStrictEqual(before);
  });
  it('is exact, choice ids included, from the second trip on', () => {
    const first = setToQuiz(quizToSet(templateQuiz(), info).set).quiz;
    expect(setToQuiz(quizToSet(first, info).set).quiz).toStrictEqual(first);
  });
  it('gives every choice in the quiz its own id', () => {
    const ids = setToQuiz(quizToSet(templateQuiz(), info).set).quiz.questions.flatMap((q) => q.choices.map((choice) => choice.id));
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe('a select-all question with one correct choice', () => {
  const single = () => quizToSet(quizOf(question('Which is a fruit?', [['apple', true], ['chair', false]])), info).set;
  const selectAll = (): StudySet => {
    const set = single();
    items(set)[0]!.answerType = 'multiple';
    return set;
  };
  it('stays select-all through the quiz and back', () => {
    const set = selectAll();
    expect(validate(set)).toEqual([]);
    const { quiz } = setToQuiz(viaFile(set));
    expect(quiz.questions[0]!.answerType).toBe('multiple');
    // The quiz copies its questions before a student takes them, and the type goes with the copy.
    expect((playable(quiz).questions[0] as QuizQuestion).answerType).toBe('multiple');
    expect(quizToSet(playable(quiz), info).set.items).toStrictEqual(set.items);
  });
  it('scores all or nothing', () => {
    const [q] = setToQuiz(selectAll()).quiz.questions;
    const [apple, chair] = q!.choices.map((choice) => choice.id);
    expect(scoreQuestion(q!, [apple!]).correct).toBe(true);
    expect(scoreQuestion(q!, [apple!, chair!]).correct).toBe(false);
  });
  it('says nothing about the type when the ticks already do', () => {
    expect('answerType' in setToQuiz(single()).quiz.questions[0]!).toBe(false);
    const { quiz } = setToQuiz(quizToSet(templateQuiz(), info).set);
    expect(quiz.questions.map((q) => 'answerType' in q)).toEqual([false, false]);
    expect(quiz.questions.map(inferType)).toEqual(['single', 'multiple']);
  });
  it('becomes select-all when the author ticks a second choice', () => {
    const { quiz } = setToQuiz(single());
    quiz.questions[0]!.choices[1]!.correct = true;
    const { set } = quizToSet(quiz, info);
    expect(items(set)[0]).toMatchObject({ answerType: 'multiple', answer: ['a', 'b'] });
    expect(validate(set)).toEqual([]);
  });
});

describe('unfinished quizzes', () => {
  it('leaves out blank questions and blank choices, and keeps the right ticks', () => {
    const { set } = quizToSet(quizOf(blankQuestion(), question('Which is a fruit?', [['', false], ['chair', false], [' ', true], ['apple', true]])), info);
    expect(items(set)).toHaveLength(1);
    expect(items(set)[0]).toMatchObject({ choices: [{ id: 'a', text: 'chair' }, { id: 'b', text: 'apple' }], answer: ['b'] });
    expect(validate(set)).toEqual([]);
  });
  it('keeps a half-written question for the validator to name', () => {
    const { set } = quizToSet(quizOf(question('Which is a fruit?', [['apple', false], ['chair', false]])), info);
    expect(validate(set).map((problem) => `${problem.code} ${problem.path}`)).toEqual(['answer-count items[0].answer']);
  });
  it('does not cut or repeat anything over a limit', () => {
    const nine = question('Pick one', Array.from({ length: 9 }, (_, i) => [`choice ${i}`, i === 0] as [string, boolean]));
    const { set } = quizToSet(quizOf(nine), info);
    expect(items(set)[0]!.choices).toHaveLength(9);
    expect(validate(set).map((problem) => problem.code)).toEqual(expect.arrayContaining(['too-many', 'bad-value']));
    expect(validate(set).map((problem) => problem.code)).not.toContain('duplicate-id');
  });
  it('gives a quiz without a title a set title, and takes it off again', () => {
    const { set } = quizToSet(blankQuiz(), info);
    expect([set.title, set.items]).toEqual(['New quiz', []]);
    expect(validate(set)).toEqual([]);
    expect(setToQuiz(set).quiz).toEqual({ title: '', questions: [] });
    expect(setToQuiz({ ...set, title: 'Tools' }).quiz.title).toBe('Tools');
  });
});

describe('pictures', () => {
  const withPicture = (): StudySet => {
    const { set } = quizToSet(quizOf(question('Which part is the roof?', [['top', true], ['side', false]]), question('And the door?', [['top', false], ['front', true]])), info);
    items(set).forEach((item) => { item.image = picture.id; });
    return { ...set, assets: [picture] };
  };
  it('keeps a picture on this site with its size, description and credit, once', () => {
    const set = withPicture();
    expect(validate(set)).toEqual([]);
    const { quiz } = setToQuiz(viaFile(set));
    expect(quiz.questions[0]).toMatchObject({ image: picture.path, imageWidth: 800, imageHeight: 600 });
    expect(quizToSet(quiz, info)).toStrictEqual({ set, picturesLeftOut: [] });
  });
  it.each([
    ['two pictures', { path: '/learn/tree.svg', alt: 'A tree' }],
    ['two descriptions of one picture', { alt: 'A house with a red roof' }],
    ['two credits for one picture', { credit: 'Another sample credit' }],
  ])('keeps %s apart when questions from two sets use the same picture id', (_, change) => {
    const { quiz } = setToQuiz(withPicture());
    const other = { ...picture, ...change };
    Object.assign(quiz.questions[1]!, { image: other.path, asset: other });
    const { set } = quizToSet(quiz, info);
    expect(set.assets).toEqual([picture, { ...other, id: 'img1-2' }]);
    expect(items(set).map((item) => item.image)).toEqual(['img1', 'img1-2']);
    expect(validate(set)).toEqual([]);
  });
  it('says which questions have a picture the set cannot hold', () => {
    const { quiz } = setToQuiz(withPicture());
    quiz.questions[0]!.image = 'data:image/png;base64,AAAA';
    const { set, picturesLeftOut } = quizToSet(quiz, info);
    expect(picturesLeftOut).toEqual([quiz.questions[0]!.id]);
    expect('image' in items(set)[0]!).toBe(false);
    expect(items(set)[1]!.image).toBe(picture.id);
    expect(validate(set)).toEqual([]);
  });
});

describe('sets with more than quiz questions', () => {
  it('lists the items and the choice explanations the quiz does not show', () => {
    const { set } = quizToSet(templateQuiz(), info);
    items(set)[1]!.choiceRationales = { a: 'It has holes.' };
    const card: TermItem = { id: 'card-1', kind: 'term', status: 'draft', tags: [], sourceIds: [], created: now, updated: now, front: 'whisk', back: 'adds air' };
    const view = setToQuiz({ ...set, items: [card, ...set.items] });
    expect(view.skipped).toEqual(['card-1']);
    expect(view.choiceNotes).toEqual([set.items[1]!.id]);
    expect(view.quiz.questions).toHaveLength(2);
  });
});
