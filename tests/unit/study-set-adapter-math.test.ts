import { describe, expect, it } from 'vitest';
import samples from '../../content/samples/math-practice.json';
import { ACTIVITY_IDS, checkPump, checkStep, type PracticeSamples, type Problem, type PumpProblem, type StepProblem } from '../../src/lib/math-board/problems';
import { DEFAULT_ROUNDING } from '../../src/lib/math-board/rounding';
import { itemToProblem, practiceToSet, problemsToSet, problemToItem, setToPractice, setToProblems } from '../../src/study-set/adapters/math';
import { MATH_ANSWER_FIELDS, type MathItem, type StudySet, type TermItem } from '../../src/study-set/types';
import { validate } from '../../src/study-set/validate';

const now = '2026-12-18T17:00:00Z';
const file = samples as unknown as PracticeSamples;
const problems = Object.values(file.problems);
const each = problems.map((problem) => [problem.activity, problem] as const);
const viaFile = (set: StudySet): StudySet => JSON.parse(JSON.stringify(set)) as StudySet;
const sampleSet = (): StudySet => structuredClone(practiceToSet(file, now));
const mathItems = (set: StudySet): MathItem[] => set.items as MathItem[];
const real = () => problemsToSet(problems, { id: 'set-math-real', title: 'Not samples', now, sample: false });

describe('the sample math problems', () => {
  it('become a valid sample set, with every activity, and come back unchanged', () => {
    const set = practiceToSet(file, now);
    expect(validate(set)).toEqual([]);
    expect(set.sample).toBe(true);
    expect(mathItems(set).map((item) => [item.id, item.activity, item.status])).toEqual(problems.map((problem) => [problem.id, problem.activity, 'sample']));
    expect(new Set(mathItems(set).map((item) => item.activity))).toEqual(new Set(ACTIVITY_IDS));
    expect(setToPractice(viaFile(set))).toStrictEqual({ file, skipped: [] });
  });
  it.each(each)('%s: every answer is in the solution, and nowhere else on the item', (_, problem) => {
    const item = problemToItem(problem, { now, sample: true });
    for (const field of [...MATH_ANSWER_FIELDS, 'targetV', 'scratch']) expect(field in item).toBe(false);
    const whole = problem as unknown as Record<string, unknown>;
    const names = [...MATH_ANSWER_FIELDS, 'targetV', 'scratch'].filter((field) => field in whole);
    expect(item.solution).toEqual(Object.fromEntries(names.map((field) => [field, whole[field]])));
    expect(itemToProblem(item)).toStrictEqual(problem);
  });
  it('are checked the same way after the trip', () => {
    const back = setToProblems(viaFile(sampleSet())).problems;
    const step = back.find((problem) => problem.activity === 'step-builder') as StepProblem;
    expect(checkStep(step, { placedId: step.rightFactor, typed: String(step.result), unit: step.unit }, DEFAULT_ROUNDING)).toBe('right');
    const pump = back.find((problem) => problem.activity === 'pump') as PumpProblem;
    expect(checkPump(pump, { rate: '125', gtt: '31' }, DEFAULT_ROUNDING)).toBe('right');
  });
  it('refuses a file that is not a sample', () => {
    expect(() => practiceToSet({ ...file, status: 'published' as 'sample' }, now)).toThrow('only sample math problems');
  });
});

describe('problems that are not samples', () => {
  it.each(each)('%s: the item never carries a solution', (_, problem) => {
    const item = problemToItem(problem, { now, sample: false });
    expect('solution' in item).toBe(false);
    expect(item.status).toBe('draft');
    expect(itemToProblem(item)).toBeNull();
  });
  it('make a valid set with no answer, explanation or working anywhere in the file', () => {
    const set = real();
    expect(validate(set)).toEqual([]);
    expect(set.sample).toBe(false);
    const text = JSON.stringify(set);
    for (const problem of problems as unknown as Array<Record<string, any>>) {
      const giveaways = [
        problem.feedRight, problem.feedWrong, ...(problem.why ?? []), ...problem.scratch.lines.map((line: { t: string }) => line.t),
        ...(problem.methods ?? []).map((method: { line: string }) => method.line), ...(problem.activity === 'is-this-safe' ? problem.steps.map((step: { m: string }) => step.m) : []),
        ...(problem.notes ? [problem.notes.mathLine, problem.notes.gttLine, problem.notes.checkLine, problem.notes.bedside] : []), problem.setup,
      ].filter((entry): entry is string => typeof entry === 'string');
      expect(giveaways.length).toBeGreaterThan(0);
      for (const giveaway of giveaways) expect(text).not.toContain(JSON.stringify(giveaway).slice(1, -1));
    }
    expect(mathItems(set).every((item) => !('crossed' in item) || (item.crossed as unknown[]).length === 0)).toBe(true);
  });
  it('cannot be played, even when someone puts a solution in the file', () => {
    const set = { ...sampleSet(), sample: false };
    expect(setToProblems(set)).toEqual({ problems: [], skipped: problems.map((problem) => problem.id) });
    expect(setToPractice(set)).toBeNull();
  });
});

describe('damaged and mixed sets', () => {
  const broken = (activity: Problem['activity'], solution: Record<string, unknown>): MathItem => {
    const item = mathItems(sampleSet()).find((entry) => entry.activity === activity)!;
    return { ...item, solution: { ...item.solution, ...solution } };
  };
  it('does not play a problem whose solution is missing something or points at nothing', () => {
    expect(itemToProblem(broken('step-builder', { rightFactor: 'nowhere' }))).toBeNull();
    expect(itemToProblem(broken('step-builder', { result: '10' }))).toBeNull();
    expect(itemToProblem(broken('measure-it', { targetV: undefined }))).toBeNull();
    expect(itemToProblem(broken('quiz', { rightIndex: 4 }))).toBeNull();
    expect(itemToProblem(broken('measure-it', { targetV: 150 }))).toBeNull();
    expect(itemToProblem(broken('measure-it', { targetV: 50.5 }))).toBeNull();
    expect(itemToProblem(broken('is-this-safe', { why: 'because' }))).toBeNull();
    expect(itemToProblem({ ...broken('quiz', {}), activity: 'toString' as 'quiz' })).toBeNull();
  });
  it.each<[string, MathItem['activity'], object]>([
    ['a unit that is not offered', 'step-builder', { unit: 'mcg' }],
    ['no hours', 'pump', { hours: 0 }],
    ['no volume', 'pump', { volume: 0 }],
    ['no drop factor', 'pump', { dropFactor: 0 }],
  ])('does not play a problem with %s, which no answer could get right', (_, activity, change) => {
    const set = sampleSet();
    const item = Object.assign(mathItems(set).find((entry) => entry.activity === activity)!, change);
    expect(setToProblems(set).skipped).toEqual([item.id]);
  });
  it('does not play a problem that is not marked as a sample, even in a sample set', () => {
    const set = sampleSet();
    const item = mathItems(set).find((entry) => entry.activity === 'quiz')!;
    item.status = 'published';
    expect(validate(set)).toEqual([]);
    expect(setToProblems(set).skipped).toEqual([item.id]);
  });
  it('writes the set\'s present title into the file', () => {
    expect(setToPractice({ ...sampleSet(), title: 'Renamed' })!.file.label).toBe('Renamed');
  });
  it('also reads the dose under the name the format gives it', () => {
    const { targetV } = file.problems['measure-it'] as { targetV?: number };
    const item = mathItems(sampleSet()).find((entry) => entry.activity === 'measure-it')!;
    const { targetV: _, ...others } = item.solution!;
    expect(itemToProblem({ ...item, solution: { ...others, target: targetV } })).toStrictEqual(file.problems['measure-it']);
  });
  it('plays without the sample handwriting, and takes nothing else from the solution', () => {
    expect(itemToProblem(broken('quiz', { scratch: 'x' }))!.scratch).toEqual({ lines: [], circle: -1 });
    const problem = itemToProblem(broken('quiz', { id: 'other', choices: [] }))!;
    expect(problem).toStrictEqual(file.problems.quiz);
  });
  it('names the items it cannot use', () => {
    const set = sampleSet();
    const card: TermItem = { id: 'card-1', kind: 'term', status: 'sample', tags: [], sourceIds: [], created: now, updated: now, front: 'whisk', back: 'adds air' };
    set.items.push(card, { ...set.items[4]!, id: 'second-quiz' });
    expect(setToProblems(set).skipped).toEqual(['card-1']);
    expect(setToPractice(set)).toEqual({ file, skipped: ['card-1', 'second-quiz'] });
    set.items.shift();
    expect(setToPractice(set)).toBeNull();
    expect(setToPractice({ ...set, ext: {} })).toBeNull();
  });
  it('writes no problem with another status into the sample file', () => {
    const set = practiceToSet(file, now);
    const first = set.items[0]!;
    set.items.unshift({ ...structuredClone(first), id: 'draft-one', status: 'draft' });
    expect(validate(set)).toEqual([]);
    expect(setToPractice(set)).toEqual({ file, skipped: ['draft-one'] });
    first.status = 'published';
    expect(setToPractice(set)).toBeNull();
  });
});
