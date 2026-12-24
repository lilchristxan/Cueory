/**
 * Medication kit case studies: checking a step, walking through a case, and validating the case file.
 * Pure logic, no React. The pictures and the case screen read these functions.
 */
import { measures, SYRINGE_SPECS } from './specs';
import type {
  CaseSamples, CaseStep, CaseStudyData, ClockData, DrugLabelData, RightId, StepAnswer, SyringeId,
} from './types';

const EPS = 1e-9;
const same = (a: number, b: number): boolean => Math.abs(a - b) < 1e-6;

/** Is this answer right for this step? An answer of the wrong kind is wrong. */
export function checkStep(step: CaseStep, answer: StepAnswer): boolean {
  if (answer.kind !== step.kind) return false;
  switch (step.kind) {
    case 'pick-supply':
    case 'pick-syringe':
    case 'pick-patient':
    case 'pick-time':
    case 'pick-choice':
      return 'id' in answer && answer.id === step.answer;
    case 'draw-dose': {
      if (!('value' in answer) || !Number.isFinite(answer.value)) return false;
      const spec = SYRINGE_SPECS[step.syringe];
      return Math.abs(answer.value - step.target) < spec.step / 2 - EPS;
    }
    case 'count-tablets':
      if (step.targetHalves === null) return 'hold' in answer && answer.hold === true;
      return 'halves' in answer && answer.halves === step.targetHalves;
    case 'pick-site':
      return 'site' in answer && step.answer.includes(answer.site);
    case 'check-label':
      if (!('verdict' in answer)) return false;
      return step.mismatch === null ? answer.verdict === 'match' : answer.verdict === step.mismatch;
    default:
      return false;
  }
}

export interface CaseState {
  index: number;
  results: Record<string, { tries: number; right: boolean }>;
  done: boolean;
}

export type CaseAction =
  | { type: 'answer'; answer: StepAnswer }
  | { type: 'next' }
  | { type: 'back' }
  | { type: 'restart' };

export function initialCase(_study: CaseStudyData): CaseState {
  return { index: 0, results: {}, done: false };
}

export function currentStep(state: CaseState, study: CaseStudyData): CaseStep {
  return study.steps[Math.min(Math.max(state.index, 0), study.steps.length - 1)]!;
}

function isRight(state: CaseState, stepId: string): boolean {
  return state.results[stepId]?.right === true;
}

/**
 * Answer: counts a try on the current step and marks it right when the answer passes. A step already right stays
 * right, and further answers on it do not add tries. Next: moves on only from a right step; after the last step the
 * case is done. Back: one step back. Restart: a fresh case.
 */
export function caseReducer(state: CaseState, action: CaseAction, study: CaseStudyData): CaseState {
  switch (action.type) {
    case 'answer': {
      if (state.done) return state;
      const step = currentStep(state, study);
      const before = state.results[step.id] ?? { tries: 0, right: false };
      if (before.right) return state;
      const right = checkStep(step, action.answer);
      return { ...state, results: { ...state.results, [step.id]: { tries: before.tries + 1, right } } };
    }
    case 'next': {
      if (state.done) return state;
      const step = currentStep(state, study);
      if (!isRight(state, step.id)) return state;
      if (state.index >= study.steps.length - 1) return { ...state, done: true };
      return { ...state, index: state.index + 1 };
    }
    case 'back':
      if (state.done) return { ...state, done: false };
      return state.index > 0 ? { ...state, index: state.index - 1 } : state;
    case 'restart':
      return initialCase(study);
    default:
      return state;
  }
}

/** The rights whose steps are all right, in the order they first appear in the case. */
export function rightsDone(state: CaseState, study: CaseStudyData): RightId[] {
  const order: RightId[] = [];
  for (const step of study.steps) if (!order.includes(step.right)) order.push(step.right);
  return order.filter((right) => study.steps.filter((s) => s.right === right).every((s) => isRight(state, s.id)));
}

/** How many steps were right on the first try. */
export function firstTryCount(state: CaseState): number {
  return Object.values(state.results).filter((r) => r.right && r.tries === 1).length;
}

/** "Step 3 of 8". */
export function progressText(state: CaseState, study: CaseStudyData): string {
  const n = Math.min(Math.max(state.index, 0), study.steps.length - 1) + 1;
  return `Step ${n} of ${study.steps.length}`;
}

/** A clock's time in 24-hour time with no colon, for example "2100". */
export function clockTime(clock: Pick<ClockData, 'hour24' | 'minute'>): string {
  return `${String(clock.hour24).padStart(2, '0')}${String(clock.minute).padStart(2, '0')}`;
}

const RIGHT_IDS: RightId[] = ['patient', 'medication', 'dose', 'route', 'time', 'reason', 'documentation'];

/** Returns the case file typed, or throws an Error naming the case and step that break a rule. */
export function validateSamples(data: unknown): CaseSamples {
  const fail = (where: string, why: string): never => {
    throw new Error(`${where}: ${why}`);
  };
  if (!data || typeof data !== 'object') fail('math-cases', 'not an object');
  const d = data as CaseSamples;
  if (d.id !== 'sample-math-cases') fail('math-cases', `id must be "sample-math-cases"`);
  if (d.status !== 'sample') fail('math-cases', `status must be "sample"`);
  if (d.label !== 'sample, held for nurse review') fail('math-cases', `label must be "sample, held for nurse review"`);
  if (!Array.isArray(d.rights) || d.rights.length !== 7 || d.rights.some((r, i) => r?.id !== RIGHT_IDS[i] || !r.name)) {
    fail('math-cases', 'rights must be the seven rights in order, each with a name');
  }
  if (!Array.isArray(d.labels) || !Array.isArray(d.patients) || !Array.isArray(d.cases)) fail('math-cases', 'labels, patients and cases must be lists');

  const labels = new Map<string, DrugLabelData>();
  for (const label of d.labels) {
    if (labels.has(label.id)) fail(`label ${label.id}`, 'duplicated id');
    for (const key of ['band', 'marks', 'container', 'amount', 'per'] as const) {
      if (label[key] === undefined) fail(`label ${label.id}`, `missing ${key}`);
    }
    labels.set(label.id, label);
  }
  const patients = new Set<string>();
  for (const p of d.patients) {
    if (patients.has(p.id)) fail(`patient ${p.id}`, 'duplicated id');
    patients.add(p.id);
  }
  const clockIds = new Set<string>();
  const caseIds = new Set<string>();

  for (const c of d.cases) {
    const at = (step?: CaseStep) => (step ? `case ${c.id}, step ${step.id}` : `case ${c.id}`);
    if (caseIds.has(c.id)) fail(at(), 'duplicated case id');
    caseIds.add(c.id);
    if (!patients.has(c.patient)) fail(at(), `unknown patient ${c.patient}`);
    const stepIds = new Set<string>();
    const supply = c.steps.find((s) => s.kind === 'pick-supply');
    const draw = c.steps.find((s) => s.kind === 'draw-dose');

    const labelOf = (step: CaseStep, id: string): DrugLabelData => labels.get(id) ?? fail(at(step), `unknown label ${id}`);

    for (const step of c.steps) {
      if (stepIds.has(step.id)) fail(at(step), 'duplicated step id');
      stepIds.add(step.id);
      switch (step.kind) {
        case 'pick-supply': {
          if (new Set(step.options).size !== step.options.length) fail(at(step), 'duplicated label option');
          step.options.forEach((id) => labelOf(step, id));
          if (!step.options.includes(step.answer)) fail(at(step), 'answer is not among the options');
          const pick = labelOf(step, step.answer);
          if (!c.order.drug.toLowerCase().startsWith(pick.generic.toLowerCase())) fail(at(step), 'the answer label is not the drug on the order');
          break;
        }
        case 'pick-syringe': {
          if (!step.options.includes(step.answer)) fail(at(step), 'answer is not among the options');
          step.options.forEach((id) => SYRINGE_SPECS[id] ?? fail(at(step), `unknown syringe ${id}`));
          if (!draw) break;
          const drawSpec = SYRINGE_SPECS[draw.syringe];
          const spec = SYRINGE_SPECS[step.answer];
          if (spec.unit !== drawSpec.unit || !measures(spec, draw.target)) fail(at(step), `${step.answer} cannot measure the dose`);
          const better = step.options.find((id: SyringeId) => {
            const o = SYRINGE_SPECS[id];
            return o.unit === spec.unit && o.capacity < spec.capacity && measures(o, draw.target);
          });
          if (better) fail(at(step), `${better} is a smaller syringe that also measures the dose`);
          if (draw.syringe !== step.answer) fail(at(step), 'the dose is drawn in a different syringe from the answer');
          break;
        }
        case 'draw-dose': {
          const spec = SYRINGE_SPECS[step.syringe] ?? fail(at(step), `unknown syringe ${step.syringe}`);
          const label = labelOf(step, step.label);
          if (!measures(spec, step.target)) fail(at(step), `target ${step.target} is not measurable on ${step.syringe}`);
          if (spec.kind === 'insulin') {
            if (label.amount.unit !== 'units' || label.amount.value !== 100 || label.per.unit !== 'mL' || label.per.value !== 1) {
              fail(at(step), 'an insulin syringe needs a label of exactly 100 units per 1 mL');
            }
            if (c.order.dose.unit !== 'units' || !same(step.target, c.order.dose.value)) fail(at(step), 'target must equal the ordered units');
          } else if (c.order.dose.unit === label.amount.unit && label.per.unit === 'mL') {
            const want = c.order.dose.value / (label.amount.value / label.per.value);
            if (!same(step.target, want)) fail(at(step), `target ${step.target} should be ${want}`);
          }
          break;
        }
        case 'count-tablets': {
          const label = labelOf(step, step.label);
          const perTablet = label.amount.value / label.per.value;
          const halves = (2 * c.order.dose.value) / perTablet;
          const whole = Math.abs(halves - Math.round(halves)) < 1e-6;
          if (step.targetHalves === null) {
            if (whole && (step.splittable || Math.round(halves) % 2 === 0)) fail(at(step), `this supply gives the dose (${halves} halves), so targetHalves must not be null`);
          } else {
            if (!whole || step.targetHalves !== Math.round(halves)) fail(at(step), `targetHalves ${step.targetHalves} should be ${halves}`);
            if (!step.splittable && step.targetHalves % 2 !== 0) fail(at(step), 'the dose needs a half but the tablet is not splittable');
          }
          break;
        }
        case 'pick-patient':
          if (new Set(step.options).size !== step.options.length) fail(at(step), 'duplicated patient option');
          step.options.forEach((id) => patients.has(id) || fail(at(step), `unknown patient ${id}`));
          if (!step.options.includes(step.answer)) fail(at(step), 'answer is not among the options');
          if (step.answer !== c.patient) fail(at(step), "answer is not the case's patient");
          break;
        case 'pick-time': {
          for (const clock of step.clocks) {
            if (clockIds.has(clock.id)) fail(at(step), `duplicated clock id ${clock.id}`);
            clockIds.add(clock.id);
          }
          const right = step.clocks.find((k) => k.id === step.answer) ?? fail(at(step), 'answer is not among the clocks');
          if (clockTime(right) !== c.order.scheduled) fail(at(step), `clock ${right.id} shows ${clockTime(right)}, not ${c.order.scheduled}`);
          const analog = (k: ClockData) => k.face !== 'digital';
          const twin = step.clocks.find((k) => k.id !== right.id && k.minute === right.minute
            && (k.hour24 === right.hour24 || ((analog(k) || analog(right)) && k.hour24 % 12 === right.hour24 % 12)));
          if (twin) fail(at(step), `clock ${twin.id} looks the same as the answer`);
          break;
        }
        case 'pick-site':
          if (!step.answer.length) fail(at(step), 'answer is empty');
          if (c.order.site && !step.answer.includes(c.order.site)) fail(at(step), `answer leaves out the ordered site ${c.order.site}`);
          break;
        case 'pick-choice':
          if (new Set(step.options.map((o) => o.id)).size !== step.options.length) fail(at(step), 'duplicated option id');
          if (!step.options.some((o) => o.id === step.answer)) fail(at(step), 'answer is not among the options');
          break;
        case 'check-label':
          labelOf(step, step.label);
          break;
      }
    }
    if (supply && draw && draw.label !== supply.answer) fail(at(draw), 'the dose is drawn from a different label than the one picked');

    if (c.kind === 'injection' || c.kind === 'oral') {
      const covered = new Set(c.steps.map((s) => s.right));
      const missing = RIGHT_IDS.filter((r) => !covered.has(r));
      if (missing.length) fail(at(), `does not cover the right(s): ${missing.join(', ')}`);
    }
    if (c.kind === 'three-checks') {
      const checks = c.steps.filter((s) => s.kind === 'check-label');
      if (checks.length !== 3 || checks.some((s, i) => s.check !== i + 1)) fail(at(), 'needs exactly three label checks numbered 1, 2, 3');
    }
  }
  return d;
}
