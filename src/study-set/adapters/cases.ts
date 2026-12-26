/**
 * Case studies to and from a study set (docs/proposals/one-study-app.md, plan P4g, sections 3.3 and 3.8).
 *
 * The case file shares one list of labels, patients and rights between its cases. Each `case` item gets its own copy of
 * the ones its steps name, so it still plays when it is copied to another set. Step answers go in the item's
 * `solution`, keyed by step id. Cases are public samples only: a set that is not a sample gives back none.
 */
import { validateSamples } from '../../lib/medkit/casestudy';
import { SITE_NAMES, sitesInView } from '../../lib/medkit/sites';
import type { CaseSamples, CaseStep, CaseStudyData, DrugLabelData, PatientBand } from '../../lib/medkit/types';
import type { CaseItem, CaseStepData, StudyItem, StudySet } from '../types';

type Obj = Record<string, unknown>;
type Right = CaseSamples['rights'][number];

/** What the case screen needs for one case: the same data its page passes in. */
export interface PlayableCase {
  study: CaseStudyData;
  labels: DrugLabelData[];
  patients: PatientBand[];
  rights: Right[];
}

const record = (value: unknown): value is Obj => typeof value === 'object' && value !== null && !Array.isArray(value);
const isText = (value: unknown): boolean => typeof value === 'string';
const isNumber = (value: unknown): boolean => typeof value === 'number' && Number.isFinite(value);
const LABEL_FIELDS: readonly unknown[] = ['drug', 'strength', 'form', 'route', 'exp'];

/** Each kind of step's answer field, and what it must be before the step is played. */
const ANSWERS: Record<CaseStep['kind'], [field: string, fits: (value: unknown, step: Obj) => boolean]> = {
  'pick-supply': ['answer', isText],
  'pick-syringe': ['answer', isText],
  'draw-dose': ['target', isNumber],
  'count-tablets': ['targetHalves', (value) => value === null || isNumber(value)],
  'pick-patient': ['answer', isText],
  'pick-time': ['answer', isText],
  // Every answer must be a site the body has, and one of them must show in the step's view.
  'pick-site': ['answer', (value, { view }) => Array.isArray(value) && value.every((id) => isText(id) && Object.hasOwn(SITE_NAMES, id as string))
    && (view === 'front' || view === 'back') && sitesInView(view).some((id) => value.includes(id))],
  'pick-choice': ['answer', isText],
  'check-label': ['mismatch', (value) => value === null || LABEL_FIELDS.includes(value)],
};
/** The explanations say the answer, so they are kept with it. */
const FEEDBACK = ['feedRight', 'feedWrong'];

/** The ids of the labels and patients a case names. */
function namedIn(study: CaseStudyData): { labels: Set<string>; patients: Set<string> } {
  const labels = new Set<string>();
  const patients = new Set([study.patient]);
  for (const step of study.steps) {
    if ('label' in step) labels.add(step.label);
    if (step.kind === 'pick-supply') step.options.forEach((id) => labels.add(id));
    if (step.kind === 'pick-patient') step.options.forEach((id) => patients.add(id));
  }
  return { labels, patients };
}

export function caseToItem({ study, labels, patients, rights }: PlayableCase, now: string): CaseItem {
  const named = namedIn(study);
  const steps = study.steps.map((step) => {
    const hidden = [ANSWERS[step.kind][0], ...FEEDBACK];
    const fields = Object.entries(step);
    return {
      data: Object.fromEntries(fields.filter(([key]) => !hidden.includes(key))) as CaseStepData,
      answers: Object.fromEntries(fields.filter(([key]) => hidden.includes(key))),
    };
  });
  // A real copy, so changing one item's label never changes another's.
  return structuredClone({
    id: study.id, kind: 'case', status: 'sample', tags: [], scope: { module: study.module }, sourceIds: [], created: now, updated: now,
    title: study.title, caseKind: study.kind, now: study.now, patient: study.patient, order: study.order,
    patients: patients.filter(({ id }) => named.patients.has(id)), labels: labels.filter(({ id }) => named.labels.has(id)), rights,
    steps: steps.map(({ data }) => data),
    // `Object.fromEntries` keeps every step id, even "__proto__".
    solution: Object.fromEntries(steps.map(({ data, answers }) => [data.id, answers])),
  } satisfies CaseItem);
}

/** The case an item holds, or null when it is not a sample, its answers are incomplete or the case file's own rules refuse it. */
export function itemToCase(item: CaseItem, module = ''): PlayableCase | null {
  const { solution, labels, patients, rights } = item;
  if (item.status !== 'sample' || !record(solution)) return null;
  const steps: Obj[] = [];
  for (const step of item.steps) {
    const answers = Object.hasOwn(solution, step.id) ? solution[step.id] : null;
    if (!record(answers) || !Object.hasOwn(ANSWERS, step.kind) || !isText(step.title)) return null;
    const [field, fits] = ANSWERS[step.kind];
    if (!fits(answers[field], step as unknown as Obj) || !FEEDBACK.every((name) => isText(answers[name]))) return null;
    steps.push({ ...step, ...Object.fromEntries([field, ...FEEDBACK].map((name) => [name, answers[name]])) });
  }
  const study = {
    id: item.id, module: item.scope?.module ?? module, title: item.title, kind: item.caseKind, patient: item.patient,
    order: item.order, now: item.now, steps,
  } as unknown as CaseStudyData;
  try {
    // With only this item's own records, so a case that leans on another item's label is refused.
    validateSamples({ id: 'sample-math-cases', status: 'sample', label: 'sample, held for nurse review', rights, labels, patients, cases: [study] });
  } catch {
    return null;
  }
  return structuredClone({ study, labels, patients, rights });
}

export interface CasesView {
  cases: PlayableCase[];
  /** Ids of the items the case screen cannot play: another kind, not a sample, or a case that is not complete. They stay in the set. */
  skipped: string[];
}

/** The cases the browser can check. Only a sample set has any. */
export function setToCases(set: StudySet): CasesView {
  const cases: PlayableCase[] = [];
  const skipped: string[] = [];
  const isCase = (item: StudyItem): item is CaseItem => item.kind === 'case';
  for (const item of set.items) {
    const found = set.sample && isCase(item) ? itemToCase(item, set.scope.module) : null;
    if (found) cases.push(found);
    else skipped.push(item.id);
  }
  return { cases, skipped };
}

/* ---- the sample file, content/samples/math-cases.json ---- */

/** Throws, naming the case and step, when the file is not a sample or breaks one of its own rules. */
export function casesToSet(file: CaseSamples, now: string): StudySet {
  const { cases, labels, patients, rights, ...about } = validateSamples(file);
  const named = cases.map(namedIn);
  return {
    format: 'cueory-study-set', version: 1, id: `set-${file.id}`, title: file.label, description: '', language: 'en', created: now, updated: now,
    author: { name: '', origin: 'cueory-sample' }, sample: true, scope: { course: '', module: '', objectives: [] },
    tags: [], sources: [], assets: [], items: cases.map((study) => caseToItem({ study, labels, patients, rights }, now)),
    // The file's own order, and the records no case names, so the file can be written again as it was.
    ext: {
      mathCases: structuredClone({
        ...about,
        labelIds: labels.map(({ id }) => id),
        patientIds: patients.map(({ id }) => id),
        otherLabels: labels.filter(({ id }) => !named.some((ids) => ids.labels.has(id))),
        otherPatients: patients.filter(({ id }) => !named.some((ids) => ids.patients.has(id))),
      }),
    },
  };
}

/** Text that is the same for two values with the same fields, whatever order the fields are in. */
const sameText = (value: unknown): string =>
  JSON.stringify(value, (_, part: unknown) => (record(part) ? Object.fromEntries(Object.entries(part).sort(([a], [b]) => (a < b ? -1 : 1))) : part));

const hasTexts = (value: Obj, fields: readonly string[]): boolean => fields.every((field) => isText(value[field]));
/** The records no case names come from `ext`, which the format does not check, so a damaged one is left out of the file. */
const isLabel = (value: Obj): boolean =>
  hasTexts(value, ['id', 'generic', 'form', 'strength', 'route', 'contents', 'ndc', 'lot', 'exp', 'maker', 'band', 'container'])
  && Array.isArray(value.marks) && record(value.amount) && record(value.per);
const isPatient = (value: Obj): boolean => hasTexts(value, ['id', 'name', 'dob', 'mrn']) && Array.isArray(value.allergies);

/** One shared list of records, in the file's order, then any new ones. */
function inOrder<T extends { id: string }>(records: Map<string, T>, others: unknown, ids: unknown, fits: (value: Obj) => boolean): T[] {
  const all = new Map(records);
  for (const other of Array.isArray(others) ? (others as T[]) : []) if (record(other) && fits(other) && !all.has(other.id)) all.set(other.id, other);
  const first = Array.isArray(ids) ? (ids as string[]).filter((id) => all.has(id)) : [];
  return [...new Set([...first, ...all.keys()])].map((id) => all.get(id)!);
}

/**
 * The sample file a set was made from, with the set's present cases. The file has one list of labels, patients and
 * rights for every case, so a case whose copy differs from an earlier case's goes in `skipped`, as does one that repeats
 * a clock id or has no module, which its page needs. Null when the set did not come from the file, or no case is left.
 */
export function setToCaseFile(set: StudySet): { file: CaseSamples; skipped: string[] } | null {
  const about = set.ext?.mathCases;
  if (!set.sample || !record(about)) return null;
  const { labelIds, patientIds, otherLabels, otherPatients } = about;
  const labels = new Map<string, DrugLabelData>();
  const patients = new Map<string, PatientBand>();
  const clocks = new Set<string>();
  const kept: PlayableCase[] = [];
  const agrees = <T extends { id: string }>(shared: Map<string, T>, own: T[]) =>
    own.every((one) => !shared.has(one.id) || sameText(shared.get(one.id)) === sameText(one));
  for (const one of setToCases(set).cases) {
    const own = one.study.steps.flatMap((step) => (step.kind === 'pick-time' ? step.clocks.map(({ id }) => id) : []));
    const fits = one.study.module !== '' && agrees(labels, one.labels) && agrees(patients, one.patients) && !own.some((id) => clocks.has(id))
      && (kept.length === 0 || sameText(kept[0]!.rights) === sameText(one.rights));
    if (!fits) continue;
    kept.push(one);
    one.labels.forEach((label) => labels.set(label.id, label));
    one.patients.forEach((patient) => patients.set(patient.id, patient));
    own.forEach((id) => clocks.add(id));
  }
  if (kept.length === 0) return null;
  const ids = new Set(kept.map(({ study }) => study.id));
  return {
    file: {
      id: 'sample-math-cases', status: 'sample', label: 'sample, held for nurse review', rights: kept[0]!.rights,
      labels: inOrder(labels, otherLabels, labelIds, isLabel), patients: inOrder(patients, otherPatients, patientIds, isPatient), cases: kept.map(({ study }) => study),
    },
    skipped: set.items.filter((item) => !ids.has(item.id)).map((item) => item.id),
  };
}
