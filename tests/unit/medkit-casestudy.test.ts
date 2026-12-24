import { describe, expect, it } from 'vitest';
import {
  caseReducer, checkStep, currentStep, firstTryCount, initialCase, progressText, rightsDone, validateSamples, type CaseState,
} from '../../src/lib/medkit/casestudy';
import type { CaseSamples, CaseStep, CaseStudyData, StepAnswer } from '../../src/lib/medkit/types';

const base = { right: 'medication' as const, title: 'T', prompt: 'P', feedRight: 'R', feedWrong: 'W' };
const steps: Record<string, CaseStep> = {
  supply: { ...base, id: 's1', kind: 'pick-supply', options: ['a', 'b'], answer: 'a' },
  syringe: { ...base, id: 's2', kind: 'pick-syringe', options: ['tb-1ml', 'std-3ml'], answer: 'tb-1ml' },
  draw: { ...base, id: 's3', kind: 'draw-dose', syringe: 'tb-1ml', label: 'a', target: 0.35 },
  count: { ...base, id: 's4', kind: 'count-tablets', label: 'a', pill: { shape: 'round', color: 'white', scored: true }, splittable: true, targetHalves: 3, holdText: 'H', splitRefused: 'X' },
  hold: { ...base, id: 's5', kind: 'count-tablets', label: 'a', pill: { shape: 'oval', color: 'orange', scored: false }, splittable: false, targetHalves: null, holdText: 'H', splitRefused: 'X' },
  patient: { ...base, id: 's6', kind: 'pick-patient', options: ['p1', 'p2'], answer: 'p1' },
  time: { ...base, id: 's7', kind: 'pick-time', clocks: [{ id: 'k1', hour24: 21, minute: 0, face: 'digital' }], answer: 'k1' },
  site: { ...base, id: 's8', kind: 'pick-site', view: 'front', answer: ['abdomen-left'] },
  choice: { ...base, id: 's9', kind: 'pick-choice', options: [{ id: 'o1', text: 'x' }, { id: 'o2', text: 'y' }], answer: 'o1' },
  match: { ...base, id: 's10', kind: 'check-label', check: 1, moment: 'M', label: 'a', mismatch: null },
  strength: { ...base, id: 's11', kind: 'check-label', check: 2, moment: 'M', label: 'a', mismatch: 'strength' },
};

describe('checkStep', () => {
  it.each(['supply', 'syringe', 'patient', 'time', 'choice'] as const)('%s: right id, wrong id, wrong kind', (k) => {
    const s = steps[k] as Extract<CaseStep, { answer: string }>;
    expect(checkStep(s, { kind: s.kind, id: s.answer } as StepAnswer)).toBe(true);
    expect(checkStep(s, { kind: s.kind, id: 'nope' } as StepAnswer)).toBe(false);
    expect(checkStep(s, { kind: s.kind === 'pick-choice' ? 'pick-supply' : 'pick-choice', id: s.answer })).toBe(false);
  });
  it('draw-dose accepts less than half a graduation off', () => {
    expect(checkStep(steps.draw!, { kind: 'draw-dose', value: 0.35 })).toBe(true);
    expect(checkStep(steps.draw!, { kind: 'draw-dose', value: 0.354 })).toBe(true);
    expect(checkStep(steps.draw!, { kind: 'draw-dose', value: 0.36 })).toBe(false);
    expect(checkStep(steps.draw!, { kind: 'draw-dose', value: Number.NaN })).toBe(false);
    expect(checkStep(steps.draw!, { kind: 'pick-supply', id: 'a' })).toBe(false);
  });
  it('count-tablets', () => {
    expect(checkStep(steps.count!, { kind: 'count-tablets', halves: 3 })).toBe(true);
    expect(checkStep(steps.count!, { kind: 'count-tablets', halves: 2 })).toBe(false);
    expect(checkStep(steps.count!, { kind: 'count-tablets', hold: true })).toBe(false);
    expect(checkStep(steps.hold!, { kind: 'count-tablets', hold: true })).toBe(true);
    expect(checkStep(steps.hold!, { kind: 'count-tablets', halves: 3 })).toBe(false);
    expect(checkStep(steps.count!, { kind: 'draw-dose', value: 3 })).toBe(false);
  });
  it('pick-site', () => {
    expect(checkStep(steps.site!, { kind: 'pick-site', site: 'abdomen-left' })).toBe(true);
    expect(checkStep(steps.site!, { kind: 'pick-site', site: 'abdomen-right' })).toBe(false);
    expect(checkStep(steps.site!, { kind: 'pick-choice', id: 'abdomen-left' })).toBe(false);
  });
  it('check-label', () => {
    expect(checkStep(steps.match!, { kind: 'check-label', verdict: 'match' })).toBe(true);
    expect(checkStep(steps.match!, { kind: 'check-label', verdict: 'exp' })).toBe(false);
    expect(checkStep(steps.strength!, { kind: 'check-label', verdict: 'strength' })).toBe(true);
    expect(checkStep(steps.strength!, { kind: 'check-label', verdict: 'match' })).toBe(false);
    expect(checkStep(steps.strength!, { kind: 'pick-choice', id: 'strength' })).toBe(false);
  });
});

const study: CaseStudyData = {
  id: 'c', module: 'm', title: 'T', kind: 'injection', patient: 'p1', now: '2045',
  order: { drug: 'samplamide', doseText: '1,750 units', dose: { value: 1750, unit: 'units' }, route: 'subcut', site: 'abdomen-left', frequency: 'f', scheduled: '2100', indication: 'i', prescriber: 'x' },
  steps: [steps.supply!, { ...steps.patient!, right: 'patient' }, { ...steps.choice!, right: 'patient' }],
};
const run = (actions: Parameters<typeof caseReducer>[1][]): CaseState => actions.reduce((s, a) => caseReducer(s, a, study), initialCase(study));

describe('caseReducer and selectors', () => {
  it('starts at step 1', () => {
    const s = initialCase(study);
    expect(s).toEqual({ index: 0, results: {}, done: false });
    expect(currentStep(s, study).id).toBe('s1');
    expect(progressText(s, study)).toBe('Step 1 of 3');
  });
  it('counts tries, keeps a right step right and gates next', () => {
    let s = run([{ type: 'answer', answer: { kind: 'pick-supply', id: 'b' } }, { type: 'next' }]);
    expect(s.index).toBe(0);
    expect(s.results.s1).toEqual({ tries: 1, right: false });
    s = caseReducer(s, { type: 'answer', answer: { kind: 'pick-supply', id: 'a' } }, study);
    s = caseReducer(s, { type: 'answer', answer: { kind: 'pick-supply', id: 'b' } }, study);
    expect(s.results.s1).toEqual({ tries: 2, right: true });
    s = caseReducer(s, { type: 'next' }, study);
    expect(progressText(s, study)).toBe('Step 2 of 3');
    expect(rightsDone(s, study)).toEqual(['medication']);
    expect(firstTryCount(s)).toBe(0);
  });
  it('finishes after the last step, goes back and restarts', () => {
    let s = run([
      { type: 'answer', answer: { kind: 'pick-supply', id: 'a' } }, { type: 'next' },
      { type: 'answer', answer: { kind: 'pick-patient', id: 'p1' } }, { type: 'next' },
    ]);
    expect(rightsDone(s, study)).toEqual(['medication']);
    s = caseReducer(s, { type: 'answer', answer: { kind: 'pick-choice', id: 'o1' } }, study);
    expect(rightsDone(s, study)).toEqual(['medication', 'patient']);
    s = caseReducer(s, { type: 'next' }, study);
    expect(s.done).toBe(true);
    expect(s.index).toBe(2);
    expect(firstTryCount(s)).toBe(3);
    s = caseReducer(s, { type: 'back' }, study);
    expect(s.done).toBe(false);
    s = caseReducer(s, { type: 'back' }, study);
    expect(s.index).toBe(1);
    expect(caseReducer(initialCase(study), { type: 'back' }, study).index).toBe(0);
    expect(caseReducer(s, { type: 'restart' }, study)).toEqual(initialCase(study));
  });
});

// A small valid file, then one break per rule.
const lab = (id: string, amount: number, unit: 'units' | 'mg', per: 'mL' | 'tablet', generic = 'samplamide') => ({
  id, generic, form: 'F', strength: 'S', route: 'R', contents: 'C', ndc: '0000-0000-00', lot: 'L', exp: '01/2080', marks: [], band: 'blue', maker: 'M',
  container: per === 'mL' ? 'vial' : 'bottle', amount: { value: amount, unit }, per: { value: 1, unit: per },
});
const S = (o: object) => ({ ...base, ...o });
function fixture(): CaseSamples {
  return JSON.parse(JSON.stringify({
    id: 'sample-math-cases', status: 'sample', label: 'sample, held for nurse review',
    rights: ['patient', 'medication', 'dose', 'route', 'time', 'reason', 'documentation'].map((id) => ({ id, name: id })),
    labels: [lab('v5', 5000, 'units', 'mL'), lab('v10', 10000, 'units', 'mL'), lab('d100', 100, 'units', 'mL', 'demozine'), lab('t10', 10, 'mg', 'tablet', 'exemplarin')],
    patients: [{ id: 'p1', name: 'A', dob: '01/01/1990', mrn: '1', allergies: [] }, { id: 'p2', name: 'B', dob: '01/01/1991', mrn: '2', allergies: [] }],
    cases: [
      { id: 'inj', module: 'm', title: 'T', kind: 'injection', patient: 'p1', now: '2045',
        order: { drug: 'samplamide', doseText: '1,750 units', dose: { value: 1750, unit: 'units' }, route: 'subcut', site: 'abdomen-left', frequency: 'f', scheduled: '2100', indication: 'i', prescriber: 'x' },
        steps: [
          S({ id: 'supply', right: 'medication', kind: 'pick-supply', options: ['v5', 'v10'], answer: 'v5' }),
          S({ id: 'syr', right: 'dose', kind: 'pick-syringe', options: ['tb-1ml', 'std-3ml'], answer: 'tb-1ml' }),
          S({ id: 'draw', right: 'dose', kind: 'draw-dose', syringe: 'tb-1ml', label: 'v5', target: 0.35 }),
          S({ id: 'pt', right: 'patient', kind: 'pick-patient', options: ['p1', 'p2'], answer: 'p1' }),
          S({ id: 'time', right: 'time', kind: 'pick-time', clocks: [{ id: 'k1', hour24: 21, minute: 0, face: 'digital' }, { id: 'k2', hour24: 9, minute: 0, face: 'digital' }], answer: 'k1' }),
          S({ id: 'site', right: 'route', kind: 'pick-site', view: 'front', answer: ['abdomen-left'] }),
          S({ id: 'why', right: 'reason', kind: 'pick-choice', options: [{ id: 'a', text: 'a' }], answer: 'a' }),
          S({ id: 'doc', right: 'documentation', kind: 'pick-choice', options: [{ id: 'a', text: 'a' }], answer: 'a' }),
        ] },
      { id: 'ins', module: 'm', title: 'T', kind: 'three-checks', patient: 'p2', now: '0700',
        order: { drug: 'demozine', doseText: '12 units', dose: { value: 12, unit: 'units' }, route: 'subcut', frequency: 'f', scheduled: '0730', indication: 'i', prescriber: 'x' },
        steps: [
          S({ id: 'syr', kind: 'pick-syringe', options: ['insulin-30u', 'insulin-50u'], answer: 'insulin-30u' }),
          S({ id: 'draw', kind: 'draw-dose', syringe: 'insulin-30u', label: 'd100', target: 12 }),
          S({ id: 'c1', kind: 'check-label', check: 1, moment: 'm', label: 'd100', mismatch: null }),
          S({ id: 'c2', kind: 'check-label', check: 2, moment: 'm', label: 'd100', mismatch: null }),
          S({ id: 'c3', kind: 'check-label', check: 3, moment: 'm', label: 'd100', mismatch: null }),
        ] },
      { id: 'oral', module: 'm', title: 'T', kind: 'three-checks', patient: 'p1', now: '0800',
        order: { drug: 'exemplarin', doseText: '15 mg', dose: { value: 15, unit: 'mg' }, route: 'PO', frequency: 'f', scheduled: '0900', indication: 'i', prescriber: 'x' },
        steps: [
          S({ id: 'count', kind: 'count-tablets', label: 't10', pill: { shape: 'round', color: 'white', scored: true }, splittable: true, targetHalves: 3, holdText: 'h', splitRefused: 'r' }),
          S({ id: 'c1', kind: 'check-label', check: 1, moment: 'm', label: 't10', mismatch: null }),
          S({ id: 'c2', kind: 'check-label', check: 2, moment: 'm', label: 't10', mismatch: 'strength' }),
          S({ id: 'c3', kind: 'check-label', check: 3, moment: 'm', label: 't10', mismatch: null }),
        ] },
    ],
  }));
}
type Any = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const breaks: Array<[string, (d: Any) => void, RegExp]> = [
  ['wrong id', (d) => { d.id = 'x'; }, /id must be/],
  ['wrong status', (d) => { d.status = 'live'; }, /status/],
  ['wrong label', (d) => { d.label = 'sample'; }, /label must be/],
  ['unknown label', (d) => { d.cases[0].steps[0].options.push('zz'); }, /case inj, step supply: unknown label zz/],
  ['duplicated label', (d) => { d.labels.push(d.labels[0]); }, /label v5: duplicated/],
  ['duplicated patient', (d) => { d.patients.push(d.patients[0]); }, /patient p1: duplicated/],
  ['unknown patient', (d) => { d.cases[0].steps[3].options = ['p1', 'p9']; }, /unknown patient p9/],
  ['duplicated clock', (d) => { d.cases[0].steps[4].clocks[1].id = 'k1'; }, /duplicated clock id k1/],
  ['answer not an option', (d) => { d.cases[0].steps[6].answer = 'zz'; }, /case inj, step why: answer is not among/],
  ['target not measurable', (d) => { d.cases[0].steps.splice(1, 1); d.cases[0].steps[1].target = 0.355; }, /not measurable/],
  ['target arithmetic', (d) => { d.cases[0].steps[2].target = 0.17; }, /should be 0.35/],
  ['syringe cannot measure', (d) => { d.cases[0].steps[1].answer = 'std-3ml'; }, /std-3ml cannot measure/],
  ['insulin units', (d) => { d.cases[1].steps[1].target = 14; d.cases[1].order.dose.value = 12; }, /ordered units/],
  ['insulin label', (d) => { d.cases[1].steps[1].label = 'v5'; }, /100 units per 1 mL/],
  ['tablet halves', (d) => { d.cases[2].steps[0].targetHalves = 2; }, /targetHalves 2 should be 3/],
  ['half of unsplittable', (d) => { d.cases[2].steps[0].splittable = false; }, /not splittable/],
  ['clock time', (d) => { d.cases[0].steps[4].answer = 'k2'; }, /shows 0900, not 2100/],
  ['analog twin', (d) => { d.cases[0].steps[4].clocks[1].face = 'wall'; }, /looks the same/],
  ['wrong patient', (d) => { d.cases[0].steps[3].answer = 'p2'; }, /not the case's patient/],
  ['empty site', (d) => { d.cases[0].steps[5].answer = []; }, /answer is empty/],
  ['site left out', (d) => { d.cases[0].steps[5].answer = ['abdomen-right']; }, /leaves out the ordered site/],
  ['seven rights', (d) => { d.cases[0].steps.pop(); }, /case inj: does not cover the right\(s\): documentation/],
  ['three checks count', (d) => { d.cases[2].steps.pop(); }, /case oral: needs exactly three/],
  ['three checks numbering', (d) => { d.cases[2].steps[2].check = 3; d.cases[2].steps[3].check = 2; }, /numbered 1, 2, 3/],
];

describe('validateSamples', () => {
  it('accepts a valid file', () => {
    expect(validateSamples(fixture()).cases).toHaveLength(3);
  });
  it.each(breaks)('throws for %s', (_name, mutate, message) => {
    const d = fixture();
    mutate(d);
    expect(() => validateSamples(d)).toThrow(message);
  });
});
