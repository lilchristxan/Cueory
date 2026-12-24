import { describe, expect, it } from 'vitest';
import samples from '../../content/samples/math-cases.json';
import { caseReducer, checkStep, currentStep, firstTryCount, initialCase, validateSamples } from '../../src/lib/medkit/casestudy';
import type { CaseSamples, CaseStep, CaseStudyData, StepAnswer } from '../../src/lib/medkit/types';
import { casesToSet, itemToCase, setToCaseFile, setToCases } from '../../src/study-set/adapters/cases';
import { CASE_STEP_ANSWER_FIELDS, type CaseItem, type StudySet, type TermItem } from '../../src/study-set/types';
import { validate } from '../../src/study-set/validate';

const now = '2026-12-18T17:00:00Z';
const file = samples as unknown as CaseSamples;
const viaFile = (set: StudySet): StudySet => JSON.parse(JSON.stringify(set)) as StudySet;
const sampleSet = (): StudySet => viaFile(casesToSet(file, now));
const items = (set: StudySet): CaseItem[] => set.items as CaseItem[];
const each = file.cases.map((study) => [study.id, study] as const);
const itemOf = (id: string, set = sampleSet()): CaseItem => items(set).find((item) => item.id === id)!;
type Answers = Record<string, Record<string, unknown>>;

function rightAnswer(step: CaseStep): StepAnswer {
  switch (step.kind) {
    case 'draw-dose': return { kind: step.kind, value: step.target };
    case 'count-tablets': return step.targetHalves === null ? { kind: step.kind, hold: true } : { kind: step.kind, halves: step.targetHalves };
    case 'pick-site': return { kind: step.kind, site: step.answer[0]! };
    case 'check-label': return { kind: step.kind, verdict: step.mismatch ?? 'match' };
    default: return { kind: step.kind, id: step.answer };
  }
}

/** Changes the answers of the first step of a kind, wherever it is in the set. */
function damage(kind: CaseStep['kind'], change: (answers: Record<string, unknown>) => void): { set: StudySet; id: string } {
  const set = sampleSet();
  const item = items(set).find(({ steps }) => steps.some((step) => step.kind === kind))!;
  change((item.solution as Answers)[item.steps.find((step) => step.kind === kind)!.id]!);
  return { set, id: item.id };
}

describe('the sample cases', () => {
  it('become a valid sample set and come back unchanged, with every label and patient', () => {
    const before = structuredClone(file);
    const set = casesToSet(file, now);
    expect(validate(set)).toEqual([]);
    expect(items(set).map((item) => [item.id, item.caseKind, item.scope?.module])).toEqual(file.cases.map((study) => [study.id, study.kind, study.module]));
    const back = setToCaseFile(viaFile(set));
    expect(back).toStrictEqual({ file, skipped: [] });
    expect(() => validateSamples(back!.file)).not.toThrow();
    expect(file).toStrictEqual(before);
  });
  it.each(each)('%s stands alone: only the labels and patients it names, and all seven rights', (id, study) => {
    const item = itemOf(id);
    const labels = new Set<string>();
    const patients = new Set([study.patient]);
    for (const step of study.steps) {
      if ('label' in step) labels.add(step.label);
      if (step.kind === 'pick-supply') step.options.forEach((option) => labels.add(option));
      if (step.kind === 'pick-patient') step.options.forEach((option) => patients.add(option));
    }
    expect(item.labels).toStrictEqual(file.labels.filter((label) => labels.has(label.id)));
    expect(item.patients).toStrictEqual(file.patients.filter((patient) => patients.has(patient.id)));
    expect(item.rights).toStrictEqual(file.rights);
    const alone = { ...sampleSet(), items: [item], ext: undefined };
    expect(validate(viaFile(alone as unknown as StudySet))).toEqual([]);
  });
  it.each(each)('%s: every answer and explanation is in the solution, and nowhere else', (id, study) => {
    const item = itemOf(id);
    const hidden = [...CASE_STEP_ANSWER_FIELDS, 'feedRight', 'feedWrong'];
    for (const step of item.steps) for (const field of hidden) expect(field in step).toBe(false);
    const expected = study.steps.map((step) => [step.id, Object.fromEntries(Object.entries(step).filter(([key]) => hidden.includes(key)))]);
    expect(item.solution).toStrictEqual(Object.fromEntries(expected));
  });
  it.each(each)('%s plays to the end from its own item, and marks a wrong answer wrong', (id, study) => {
    const back = itemToCase(itemOf(id))!;
    expect(back.study).toStrictEqual(study);
    const play: CaseStudyData = back.study;
    let state = initialCase(play);
    for (let turn = 0; turn < play.steps.length; turn += 1) {
      const step = currentStep(state, play);
      expect(checkStep(step, { kind: 'pick-choice', id: 'not-an-option' })).toBe(false);
      state = caseReducer(state, { type: 'answer', answer: rightAnswer(step) }, play);
      state = caseReducer(state, { type: 'next' }, play);
    }
    expect(state.done).toBe(true);
    expect(firstTryCount(state)).toBe(play.steps.length);
  });
  it('are real copies: changing one item changes neither the file nor another item', () => {
    const set = casesToSet(file, now);
    const [first, second] = items(set);
    first!.rights[0]!.name = 'Changed';
    expect(second!.rights[0]!.name).toBe(file.rights[0]!.name);
    expect(file.rights[0]!.name).not.toBe('Changed');
  });
  it('are refused when the file is not a sample, or names a label it does not have', () => {
    expect(() => casesToSet({ ...file, status: 'published' as 'sample' }, now)).toThrow('status must be "sample"');
    expect(() => casesToSet({ ...file, labels: [] }, now)).toThrow('unknown label');
  });
});

describe('sets the case screen cannot fully play', () => {
  it('gives back no case from a set that is not a sample, even with a solution', () => {
    const set = { ...sampleSet(), sample: false };
    expect(setToCases(set)).toEqual({ cases: [], skipped: file.cases.map(({ id }) => id) });
    expect(setToCaseFile(set)).toBeNull();
  });
  it.each<[string, CaseStep['kind'], (answers: Record<string, unknown>) => void]>([
    ['no answer', 'pick-choice', (answers) => { delete answers.answer; }],
    ['an answer that is not an option', 'pick-supply', (answers) => { answers.answer = 'nothing'; }],
    ['a target that is text', 'draw-dose', (answers) => { answers.target = String(answers.target); }],
    ['no tablet count', 'count-tablets', (answers) => { delete answers.targetHalves; }],
    ['a site that is not a list', 'pick-site', (answers) => { answers.answer = 'abdomen-left'; }],
    ['a site the body does not have', 'pick-site', (answers) => { answers.answer = [...(answers.answer as string[]), 'nowhere']; }],
    ['a label part that does not exist', 'check-label', (answers) => { answers.mismatch = 'color'; }],
    ['no explanation', 'pick-time', (answers) => { delete answers.feedWrong; }],
  ])('skips a case with %s and names it', (_, kind, change) => {
    const { set, id } = damage(kind, change);
    const view = setToCases(set);
    expect(view.skipped).toEqual([id]);
    expect(view.cases).toHaveLength(file.cases.length - 1);
    const written = setToCaseFile(set)!;
    expect(written.skipped).toEqual([id]);
    expect(written.file.cases.map((study) => study.id)).not.toContain(id);
    expect(() => validateSamples(written.file)).not.toThrow();
  });
  it('skips a case with no solution, and one missing a label it names', () => {
    const set = sampleSet();
    const [first, second] = items(set);
    delete first!.solution;
    second!.labels = [];
    expect(setToCases(set).skipped).toEqual([first!.id, second!.id]);
  });
  it('names the items of another kind, and leaves them in the set', () => {
    const set = sampleSet();
    const term: TermItem = { id: 't1', kind: 'term', status: 'sample', tags: [], sourceIds: [], created: now, updated: now, front: 'Front', back: 'Back' };
    set.items.push(term);
    expect(setToCases(set).skipped).toEqual(['t1']);
    expect(setToCaseFile(set)).toStrictEqual({ file, skipped: ['t1'] });
  });
  it('skips a case that is not marked as a sample, even in a sample set', () => {
    const set = sampleSet();
    const first = items(set)[0]!;
    first.status = 'published';
    expect(validate(set)).toEqual([]);
    expect(setToCases(set).skipped).toEqual([first.id]);
  });
  it('writes no case without a module into the file', () => {
    const set = sampleSet();
    const first = items(set)[0]!;
    delete first.scope;
    expect(setToCaseFile(set)!.skipped).toEqual([first.id]);
  });
  it('uses the set\'s module when a case has none of its own', () => {
    const set = sampleSet();
    set.scope.module = 'injections-syringes';
    delete items(set)[0]!.scope;
    expect(setToCases(set).cases[0]!.study.module).toBe('injections-syringes');
  });
});

describe('writing the case file again', () => {
  it('leaves out, by name, a case whose copy of a shared label or right was changed', () => {
    const changedLabel = sampleSet();
    const lists = items(changedLabel);
    const again = lists.findIndex((item, index) => index > 0 && item.labels.some(({ id }) => lists[0]!.labels.some((label) => label.id === id)));
    const shared = lists[again]!.labels.find(({ id }) => lists[0]!.labels.some((label) => label.id === id))!;
    shared.maker = 'Another sample maker';
    expect(setToCases(changedLabel).skipped).toEqual([]);
    expect(setToCaseFile(changedLabel)!.skipped).toContain(lists[again]!.id);

    const changedRight = sampleSet();
    items(changedRight)[1]!.rights[0]!.name = 'Another name';
    expect(setToCaseFile(changedRight)!.skipped).toEqual([file.cases[1]!.id]);
  });
  it('leaves out a copied case, because the file allows each clock id once', () => {
    const set = sampleSet();
    set.items.push({ ...structuredClone(items(set)[0]!), id: 'inj-copy' });
    expect(validate(set)).toEqual([]);
    expect(setToCases(set).cases).toHaveLength(file.cases.length + 1);
    const written = setToCaseFile(set)!;
    expect(written).toStrictEqual({ file, skipped: ['inj-copy'] });
    expect(() => validateSamples(written.file)).not.toThrow();
  });
  it('leaves out, by name, a case with another status', () => {
    const set = casesToSet(file, now);
    const first = set.items[0]!;
    first.status = 'draft';
    expect(validate(set)).toEqual([]);
    const written = setToCaseFile(set)!;
    expect(written.skipped).toEqual([first.id]);
    expect(written.file.cases.map(({ id }) => id)).not.toContain(first.id);
  });
  it('does not mind the order of a record\'s fields', () => {
    const set = sampleSet();
    for (const item of items(set).slice(1)) item.labels = item.labels.map((label) => Object.fromEntries(Object.entries(label).reverse()) as unknown as typeof label);
    expect(setToCaseFile(set)).toEqual({ file, skipped: [] });
  });
  it('leaves damaged spare records out of the file', () => {
    const set = sampleSet();
    const about = set.ext!.mathCases as Record<string, unknown>;
    about.otherLabels = [null, {}, { id: 5 }, { id: 'x' }];
    about.otherPatients = [{}, { id: 'x' }];
    const written = setToCaseFile(set)!;
    expect(() => casesToSet(written.file, now)).not.toThrow();
    expect(written.file.labels.every(({ generic }) => typeof generic === 'string')).toBe(true);
    expect(written.file.patients.every(({ name }) => typeof name === 'string')).toBe(true);
  });
  it('keeps the answer of a step called "__proto__"', () => {
    const odd = structuredClone(file);
    odd.cases = [odd.cases[0]!];
    odd.cases[0]!.steps[0]!.id = '__proto__';
    const set = casesToSet(odd, now);
    expect(setToCases(set)).toMatchObject({ skipped: [], cases: [{ study: odd.cases[0] }] });
  });
  it('is null for a set that did not come from the file, or has no case left', () => {
    const { ext: _, ...made } = sampleSet();
    expect(setToCaseFile(made)).toBeNull();
    expect(setToCaseFile({ ...sampleSet(), items: [] })).toBeNull();
  });
});
