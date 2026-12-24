import { describe, expect, it } from 'vitest';
import { sampleChecker, sampleQuestionsFromData } from '../../src/islands/questions';
import { questionFileToSet, setToQuestionFile, setToSampleQuestions, type QuestionFile } from '../../src/study-set/adapters/questions';
import type { McqItem, StudySet, TermItem } from '../../src/study-set/types';
import { validate } from '../../src/study-set/validate';

const now = '2026-12-18T17:00:00Z';
const files = Object.entries(import.meta.glob<QuestionFile>('../../content/questions/*.json', { eager: true, import: 'default' }));
const viaFile = (set: StudySet): StudySet => JSON.parse(JSON.stringify(set)) as StudySet;
const sampleSet = (): StudySet => structuredClone(questionFileToSet(files[0]![1], now));
const mcq = (set: StudySet, type: 'single' | 'multiple'): McqItem => (set.items as McqItem[]).find((item) => item.answerType === type)!;

describe('sample question files', () => {
  it('finds the samples, with both question types', () => {
    expect(new Set(files.flatMap(([, file]) => file.items.map((item) => item.type)))).toEqual(new Set(['single', 'sata']));
  });
  it.each(files)('%s becomes a valid sample set and comes back unchanged', (_, file) => {
    const set = questionFileToSet(file, now);
    expect(validate(set)).toEqual([]);
    expect(set.sample).toBe(true);
    expect((set.items as McqItem[]).map((item) => [item.id, item.status, item.stem, item.answerType, item.choices, item.answer, item.choiceRationales]))
      .toEqual(file.items.map((item) => [item.id, 'sample', item.stem, item.type === 'sata' ? 'multiple' : 'single', item.choices, item.key, item.rationales]));
    expect(setToQuestionFile(viaFile(set))).toStrictEqual({ file, skipped: [], overallNotes: [] });
  });
  it.each(files)('%s plays in the sample player', async (_, file) => {
    const { items } = setToSampleQuestions(viaFile(questionFileToSet(file, now)));
    expect(sampleQuestionsFromData('/questions/sample.json', { status: 'sample', items }).status).toBe('ready');
    const [fromSet, fromFile] = [sampleChecker(items), sampleChecker(file.items)];
    for (const { id, key } of file.items) expect(await fromSet(id, key)).toEqual(await fromFile(id, key));
  });
  it('keeps select-all with one correct choice as select-all', () => {
    const set = sampleSet();
    const item = mcq(set, 'multiple');
    item.answer = item.answer.slice(0, 1);
    expect(validate(set)).toEqual([]);
    const { file } = setToQuestionFile(set)!;
    expect(file.items.find((question) => question.id === item.id)).toMatchObject({ type: 'sata', key: item.answer });
    expect(mcq(questionFileToSet(file, now), 'multiple')).toStrictEqual(item);
  });
});

describe('samples only', () => {
  it('refuses a file or a question that is not a sample', () => {
    const file = files[0]![1];
    expect(() => questionFileToSet({ ...file, status: 'published' as 'sample' }, now)).toThrow('only sample questions');
    expect(() => questionFileToSet({ ...file, items: [{ ...file.items[0]!, status: 'published' }] }, now)).toThrow('only sample questions');
  });
  it('gives no keys from a set that is not a sample', () => {
    const set = { ...sampleSet(), sample: false };
    expect(setToSampleQuestions(set)).toEqual({ items: [], skipped: set.items.map((item) => item.id), overallNotes: [] });
    expect(setToQuestionFile(set)).toBeNull();
  });
  it('is null for a set that did not come from a file', () => {
    for (const ext of [undefined, {}, { questionFile: [] }, { questionFile: { id: 'x' } }]) expect(setToQuestionFile({ ...sampleSet(), ext })).toBeNull();
  });
});

describe('sets with more than the player shows', () => {
  it('names what it cannot use and what it does not show', () => {
    const set = sampleSet();
    const [first, second, third] = set.items as McqItem[];
    first!.choices.push({ id: 'f', text: 'a bowl' });
    second!.rationale = 'Days end in "day".';
    second!.choiceRationales.a = ' ';
    third!.status = 'draft';
    const card: TermItem = { id: 'card-1', kind: 'term', status: 'sample', tags: [], sourceIds: [], created: now, updated: now, front: 'whisk', back: 'adds air' };
    set.items.push(card);
    const view = setToSampleQuestions(set);
    expect(view.skipped).toEqual([first!.id, third!.id, 'card-1']);
    expect(view.overallNotes).toEqual([second!.id]);
    expect(view.items).toHaveLength(1);
    // The one question left has a choice with no explanation, which a file must have.
    expect(setToQuestionFile(set)).toBeNull();
    expect('a' in view.items[0]!.rationales).toBe(false);
    expect(() => sampleChecker(view.items)).not.toThrow();
  });
  it('names a question with a picture, which neither the player nor a file can show', () => {
    const set = sampleSet();
    const item = mcq(set, 'single');
    set.assets.push({ id: 'pic', kind: 'image', path: '/learn/kitchen/whisk.svg', alt: 'A whisk', width: 10, height: 10, credit: '' });
    item.image = 'pic';
    expect(validate(set)).toEqual([]);
    expect(setToSampleQuestions(set).skipped).toEqual([item.id]);
    expect(setToQuestionFile(set)!.skipped).toEqual([item.id]);
  });
  it('gives the player no more than it opens at once, and a file no more than it may hold', () => {
    const set = sampleSet();
    const first = mcq(set, 'single');
    set.items = Array.from({ length: 101 }, (_, index) => ({ ...structuredClone(first), id: `q-${index}` }));
    expect(validate(set)).toEqual([]);
    const view = setToSampleQuestions(set);
    expect(view.skipped).toEqual(['q-100']);
    expect(sampleQuestionsFromData('/questions/sample.json', { status: 'sample', items: view.items }).status).toBe('ready');
    const written = setToQuestionFile(set)!;
    expect(written.file.items).toHaveLength(30);
    expect(written.skipped).toHaveLength(71);
  });
  it.each<[string, (item: McqItem) => void]>([
    ['a long question', (item) => { item.stem = 'x'.repeat(401); }],
    ['a long explanation', (item) => { item.choiceRationales.a = 'x'.repeat(401); }],
    ['a choice with no explanation', (item) => { item.choiceRationales.a = ''; }],
  ])('leaves %s out of the file by name, though the player can use it', (_, change) => {
    const set = sampleSet();
    const item = mcq(set, 'single');
    change(item);
    expect(validate(set)).toEqual([]);
    expect(setToSampleQuestions(set).skipped).toEqual([]);
    const written = setToQuestionFile(set)!;
    expect(written.skipped).toEqual([item.id]);
    expect(written.file.items).toHaveLength(set.items.length - 1);
  });
});
