import { describe, expect, it } from 'vitest';
import mathCases from '../../content/samples/math-cases.json';
import mathPractice from '../../content/samples/math-practice.json';
import { ACTIVITY_IDS } from '../../src/lib/math-board/problems';
import { plainText } from '../../src/lib/math-board/rich';
import { DEFAULT_ROUNDING } from '../../src/lib/math-board/rounding';
import type { CaseSamples } from '../../src/lib/medkit/types';
import { casesToSet } from '../../src/study-set/adapters/cases';
import { convertSet, type ConvertResult } from '../../src/study-set/convert';
import {
  CASE_STEP_ANSWER_FIELDS, ITEM_KINDS, MATH_ANSWER_FIELDS, type ItemKind, type StudyItem, type StudySet,
} from '../../src/study-set/types';
import { validate } from '../../src/study-set/validate';

type Obj = Record<string, any>;
const T = '2026-12-18T17:00:00Z';
const NOW = '2026-12-24T08:00:00Z';
const common = (id: string, kind: string) => ({ id, status: 'sample', tags: [], sourceIds: [], created: T, updated: T, kind });

function split(from: Obj, fields: readonly string[]): { rest: Obj; solution: Obj } {
  const rest: Obj = {}, solution: Obj = {};
  for (const [key, value] of Object.entries(from)) (fields.includes(key) ? solution : rest)[key] = value;
  return { rest, solution };
}

function math(activity: string): Obj {
  const { rest, solution } = split((mathPractice.problems as Obj)[activity], [...MATH_ANSWER_FIELDS, 'targetV']);
  return structuredClone({ ...rest, ...common(rest.id, 'math'), solution });
}

/** A sample case. `kinds` keeps only the steps of those kinds. */
function study(id: string, kinds?: readonly string[]): Obj {
  const data = mathCases.cases.find((entry) => entry.id === id)!;
  const steps = data.steps.filter((step) => !kinds || kinds.includes(step.kind)).map((step: Obj) => split(step, CASE_STEP_ANSWER_FIELDS));
  return structuredClone({
    ...common(data.id, 'case'), title: data.title, caseKind: data.kind, now: data.now, patient: data.patient, order: data.order,
    patients: mathCases.patients, labels: mathCases.labels, rights: mathCases.rights, steps: steps.map((step) => step.rest),
    solution: Object.fromEntries(steps.map((step) => [step.rest.id, step.solution])),
  });
}

const setOf = (...items: Obj[]): StudySet => ({
  format: 'cueory-study-set', version: 1, id: 'set-math-wire', title: 'Math samples', description: '', language: 'en', created: T,
  updated: T, author: { name: '', origin: 'cueory-sample' }, sample: true, scope: { course: '', module: '', objectives: [] },
  tags: [], sources: [], assets: [], items: items as unknown as StudyItem[],
});
const run = (target: ItemKind, ...items: Obj[]) => convertSet(setOf(...items), target, { now: NOW });
const LISTS = ['converted', 'defaulted', 'refused', 'tooLong'] as const;
/** The one list that holds the one source item, and its entry. */
function only(result: ConvertResult) {
  const found = LISTS.flatMap((list) => result[list].map((entry) => ({ list, entry })));
  expect(found).toHaveLength(1);
  return found[0]!;
}
const errors = (set: StudySet) => validate(set).filter((p) => !(p.level === 'warning' && p.code === 'missing-original'));

/** Section 3.5: what each math activity and each case step becomes. Everything else is refused. */
const MATH: Record<string, [ItemKind, 'converted' | 'defaulted', number]> = {
  quiz: ['mcq', 'converted', 1], 'is-this-safe': ['mcq', 'converted', 1], 'step-builder': ['mcq', 'defaulted', 1],
  pump: ['cloze', 'defaulted', 2], 'measure-it': ['term', 'defaulted', 1],
};
const STEPS: Record<string, ItemKind | null> = {
  'pick-supply': 'mcq', 'pick-syringe': 'mcq', 'pick-patient': 'mcq', 'pick-time': 'mcq', 'pick-choice': 'mcq',
  'draw-dose': 'term', 'count-tablets': 'term', 'pick-site': null, 'check-label': null,
};

describe('math rows through convertSet', () => {
  for (const activity of ACTIVITY_IDS) for (const target of ITEM_KINDS) {
    if (target === 'math') continue;
    const [kind, list, count] = MATH[activity]!;
    it(`${activity} to ${target}: ${kind === target ? list : 'refused'}`, () => {
      const result = run(target, math(activity));
      const made = only(result);
      expect(made.entry.reason).toMatch(/\S/);
      expect(made.entry.reason).not.toContain('not available yet');
      expect(made.list).toBe(kind === target ? list : 'refused');
      expect(result.set.items).toHaveLength(kind === target ? count : 0);
      for (const item of result.set.items) expect(item).toMatchObject({ kind: target, derivedFrom: math(activity).id, created: NOW, updated: NOW });
      expect(errors(result.set)).toEqual([]);
    });
  }

  it('a pump question uses the rounding it is given', () => {
    const text = (rounding?: typeof DEFAULT_ROUNDING) => (convertSet(setOf(math('pump')), 'cloze', { rounding }).set.items[1] as Obj).text;
    expect(text()).toContain('[[31]]');
    expect(text({ ...DEFAULT_ROUNDING, gtt: 'tenth' })).toContain('[[31.3]]');
  });
});

describe('case rows through convertSet', () => {
  for (const [kind, becomes] of Object.entries(STEPS)) for (const target of ['mcq', 'cloze', 'term'] as const) {
    it(`${kind} to ${target}: ${becomes === target ? 'defaulted' : 'refused'}`, () => {
      const data = mathCases.cases.find((entry) => entry.steps.some((step) => step.kind === kind))!;
      // The syringe step reads its vial from the dose step, so that one stays in the case.
      const source = study(data.id, kind === 'pick-syringe' ? [kind, 'draw-dose'] : [kind]);
      const result = run(target, source);
      const { entry } = only(result);
      const steps = entry.steps!.filter((_, i) => source.steps[i].kind === kind);
      expect(steps.length).toBeGreaterThan(0);
      for (const step of steps) expect(step).toMatchObject({ list: becomes === target ? 'defaulted' : 'refused', reason: expect.stringMatching(/\S/) });
      const made = result.set.items.filter((item) => steps.some((step) => step.stepId === (item.ext!.fromCase as Obj).step));
      expect(made).toHaveLength(becomes === target ? steps.length : 0);
      expect(errors(result.set)).toEqual([]);
    });
  }

  it('nothing is lost: every step of every case is in the report, and every step that was made is in the set', () => {
    for (const { id } of mathCases.cases) for (const target of ['mcq', 'cloze', 'term'] as const) {
      const source = study(id);
      const result = run(target, source);
      const { list, entry } = only(result);
      expect(entry.steps!.map((step) => step.stepId)).toEqual(source.steps.map((step: Obj) => step.id));
      const made = entry.steps!.filter((step) => step.list === 'converted' || step.list === 'defaulted').map((step) => step.stepId);
      expect(result.set.items.map((item) => (item.ext!.fromCase as Obj).step)).toEqual(made);
      expect(list).toBe(made.length ? 'defaulted' : 'refused');
      // Each step left out is also in the reason a student reads.
      for (const step of entry.steps!.filter((each) => each.list === 'refused')) expect(entry.reason).toContain(step.reason.replace(/\.$/, ''));
    }
  });

  it('a case with a step that is too long names the limit, and stays out when no step fits', () => {
    const source = study('inj-samplamide', ['draw-dose']);
    source.order.drug = 'x'.repeat(600);
    const { list, entry } = only(run('term', source));
    expect(list).toBe('tooLong');
    expect(entry).toMatchObject({ limit: 600, steps: [{ list: 'tooLong', limit: 600 }] });
  });
});

describe('cases read by the real case adapter', () => {
  it('all 42 questions made from the sample cases keep their explanations, for the right choice and the wrong ones', () => {
    const file = mathCases as unknown as CaseSamples;
    const set = casesToSet(file, T);
    const steps = new Map(file.cases.flatMap((study) => study.steps.map((step) => [step.id, step] as const)));
    const words = (text: string) => plainText(text).trim();
    const questions = convertSet(set, 'mcq', { now: NOW }).set.items as Obj[];
    expect(questions).toHaveLength(42);
    for (const item of questions) {
      const step = steps.get(item.ext.fromCase.step)!;
      expect(words(step.feedRight)).toMatch(/\S/);
      expect(item.rationale, step.id).toBe(words(step.feedRight));
      const wrong = item.choices.map((choice: Obj) => choice.id).filter((id: string) => id !== item.answer[0]);
      expect(item.choiceRationales, step.id).toEqual(Object.fromEntries(wrong.map((id: string) => [id, words(step.feedWrong)])));
    }
    const cards = convertSet(set, 'term', { now: NOW }).set.items as Obj[];
    expect(cards.length).toBeGreaterThan(0);
    for (const card of cards) expect(card.ext.fromCase.feedRight).toBe(words(steps.get(card.ext.fromCase.step)!.feedRight));
  });
});

describe('a set with every math and case sample', () => {
  it('counts each source once for every target, gives a valid set, and leaves the source as it was', () => {
    const set = setOf(...ACTIVITY_IDS.map(math), ...mathCases.cases.map(({ id }) => study(id)));
    expect(validate(set)).toEqual([]);
    const before = structuredClone(set);
    for (const target of ITEM_KINDS) {
      const result = convertSet(set, target, { now: NOW });
      expect(LISTS.flatMap((list) => result[list].map((entry) => entry.sourceId)).sort()).toEqual(set.items.map((item) => item.id).sort());
      expect(errors(result.set), target).toEqual([]);
      expect(new Set(result.set.items.map((item) => item.id)).size).toBe(result.set.items.length);
    }
    expect(set).toEqual(before);
  });

  it('nothing becomes a math or case item', () => {
    const card = { ...common('t1', 'term'), front: 'apple', back: 'fruit' };
    for (const target of ['math', 'case'] as const) expect(only(run(target, card)).entry.reason).toBe(`Cards cannot become ${target === 'math' ? 'math problems' : 'case studies'}.`);
  });
});
