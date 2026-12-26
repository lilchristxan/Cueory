import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { validateSamples } from '../../src/lib/medkit/casestudy';
import { SYRINGE_SPECS } from '../../src/lib/medkit/specs';
import type { CaseStep } from '../../src/lib/medkit/types';

const raw = readFileSync('content/samples/math-cases.json', 'utf8');
const data = validateSamples(JSON.parse(raw));
const label = (id: string) => data.labels.find((l) => l.id === id)!;
const of = <K extends CaseStep['kind']>(steps: CaseStep[], kind: K) => steps.filter((s) => s.kind === kind) as Extract<CaseStep, { kind: K }>[];
const FAKE = ['samplamide', 'practisol', 'trainoxin', 'demozine', 'exemplarin'];
const REAL = [
  'heparin', 'insulin', 'enoxaparin', 'morphine', 'hydromorphone', 'fentanyl', 'oxycodone', 'acetaminophen', 'ibuprofen', 'aspirin',
  'metoprolol', 'lisinopril', 'amlodipine', 'furosemide', 'digoxin', 'warfarin', 'metformin', 'levothyroxine', 'atorvastatin', 'simvastatin',
  'amoxicillin', 'cephalexin', 'ceftriaxone', 'vancomycin', 'gentamicin', 'ondansetron', 'promethazine', 'diphenhydramine', 'lorazepam', 'diazepam',
  'prednisone', 'methylprednisolone', 'potassium chloride', 'pantoprazole', 'omeprazole', 'ketorolac', 'naloxone', 'epinephrine', 'albuterol', 'glipizide',
];

describe('sample math cases', () => {
  it('is a labeled sample with the seven rights', () => {
    expect(data).toMatchObject({ id: 'sample-math-cases', status: 'sample', label: 'sample, held for nurse review' });
    expect(data.rights.map((r) => r.name)).toEqual(['Right patient', 'Right medication', 'Right dose', 'Right route', 'Right time', 'Right reason', 'Right documentation']);
    expect(data.labels.length).toBeGreaterThanOrEqual(12);
    expect(data.patients.length).toBeGreaterThanOrEqual(8);
  });

  it('has the cases the course needs, with steps in order', () => {
    const inj = data.cases.filter((c) => c.kind === 'injection');
    const oral = data.cases.filter((c) => c.kind === 'oral');
    const checks = data.cases.filter((c) => c.kind === 'three-checks');
    expect(inj.length).toBeGreaterThanOrEqual(3);
    expect(oral.length).toBeGreaterThanOrEqual(3);
    expect(checks).toHaveLength(2);
    for (const c of inj) {
      expect(c.module).toBe('injections-syringes');
      expect(c.steps.map((s) => s.kind)).toEqual(['pick-supply', 'pick-syringe', 'draw-dose', 'pick-patient', 'pick-time', 'pick-site', 'pick-choice', 'pick-choice']);
    }
    for (const c of oral) {
      expect(c.module).toBe('oral-meds');
      expect(c.steps.map((s) => s.kind)).toEqual(['pick-supply', 'count-tablets', 'pick-patient', 'pick-time', 'pick-choice', 'pick-choice', 'pick-choice']);
    }
    const halves = oral.map((c) => of(c.steps, 'count-tablets')[0]!.targetHalves);
    expect(halves).toContain(3);
    expect(halves).toContain(null);
    expect(halves.some((h) => h !== null && h % 2 === 0)).toBe(true);
    for (const c of checks) {
      expect(c.module).toBe('orders-labels');
      expect(c.steps.every((s) => s.right === 'medication')).toBe(true);
      expect(of(c.steps, 'check-label').map((s) => s.moment)).toEqual(['Taking it from the drawer', 'Preparing the dose', 'At the bedside']);
    }
    const mismatches = checks.map((c) => of(c.steps, 'check-label').map((s) => s.mismatch));
    expect(mismatches).toContainEqual([null, 'strength', null]);
    expect(mismatches).toContainEqual(['exp', null, null]);
  });

  it('re-derives every numeric answer from the order and the label', () => {
    for (const c of data.cases) {
      for (const s of of(c.steps, 'draw-dose')) {
        const l = label(s.label);
        const spec = SYRINGE_SPECS[s.syringe];
        const want = spec.unit === 'units' ? c.order.dose.value : c.order.dose.value * l.per.value / l.amount.value;
        expect(s.target, c.id).toBeCloseTo(want, 9);
        expect(Number.isInteger(Math.round(s.target / spec.step * 1e6) / 1e6), c.id).toBe(true);
        expect(of(c.steps, 'pick-syringe')[0]!.answer).toBe(s.syringe);
      }
      for (const s of of(c.steps, 'count-tablets')) {
        const l = label(s.label);
        const halves = 2 * c.order.dose.value / (l.amount.value / l.per.value);
        if (s.targetHalves === null) {
          expect(halves % 2).toBe(1);
          expect(s.splittable).toBe(false);
          expect(l.marks).toEqual(expect.arrayContaining(['extended-release', 'do-not-crush']));
        } else expect(s.targetHalves).toBe(halves);
      }
      for (const s of of(c.steps, 'pick-time')) {
        const k = s.clocks.find((x) => x.id === s.answer)!;
        expect(k.hour24 * 100 + k.minute, c.id).toBe(Number(c.order.scheduled));
        expect(s.clocks).toHaveLength(4);
        expect(new Set(s.clocks.map((x) => x.face)).size).toBeGreaterThanOrEqual(2);
      }
    }
    const answers = Object.fromEntries(data.cases.filter((c) => c.kind === 'injection').map((c) => [c.id, of(c.steps, 'pick-syringe')[0]!.answer]));
    expect(Object.values(answers).sort()).toEqual(['insulin-30u', 'std-3ml', 'std-5ml', 'tb-1ml']);
  });

  it('uses only the five made-up drugs, sample NDCs and no real drug names', () => {
    for (const l of data.labels) {
      expect(FAKE).toContain(l.generic);
      expect(l.ndc.startsWith('0000-')).toBe(true);
    }
    for (const c of data.cases) expect(FAKE).toContain(c.order.drug.split(' ')[0]);
    // Syringe ids such as "insulin-30u" come from the shared contract (specs.ts); nothing else may name a real drug.
    const lower = raw.toLowerCase().replace(/"insulin-(100|50|30)u"/g, '""');
    for (const name of REAL) expect(lower.includes(name), name).toBe(false);
    expect(data.labels.filter((l) => Number(l.exp.slice(3)) < 2027).map((l) => l.id)).toEqual(['samplamide-5000-expired']);
  });
});
