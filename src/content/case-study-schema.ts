import { z } from 'astro/zod';
import { CASE_STUDY_STEP_KINDS, type CaseStudy, type CaseStudyStepKind } from '../islands/casestudy.types';

const slugId = z
  .string()
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'use lowercase letters, digits and single dashes only');

const objectiveId = z
  .string()
  .regex(
    /^(?:[a-z0-9]+(?:-[a-z0-9]+)*|[A-Z]{1,2}\d{2}-L\d{2}-O\d{2})$/,
    'use a lowercase id or a curriculum objective id such as M05-L02-O01',
  );

const shortText = z.string().trim().min(1, 'this cannot be empty').max(200, 'too long: keep it to 200 characters or fewer');
const bodyText = z.string().trim().min(1, 'this cannot be empty').max(600, 'too long: keep it to 600 characters or fewer');

const patientSchema = z.strictObject({
  id: slugId,
  displayName: shortText,
  ageYears: z.number('ageYears must be a number').int('ageYears must be a whole number').min(0, 'ageYears cannot be negative').max(120, 'ageYears must be 120 or under'),
  setting: shortText,
  chiefComplaint: shortText,
  historySummary: bodyText,
  allergies: z.array(shortText).min(1, 'list at least 1 allergy entry (use a "none" placeholder for samples)'),
});

const findingSchema = z.strictObject({
  id: slugId,
  kind: z.enum(['vital', 'subjective', 'objective', 'lab', 'imaging', 'order', 'medication', 'event', 'note'], 'must be a valid finding kind'),
  label: shortText,
  value: shortText,
  detail: bodyText.optional(),
  flag: z.enum(['normal', 'abnormal', 'critical'], 'must be one of: normal, abnormal, critical').optional(),
});

const optionSchema = z.strictObject({
  id: slugId,
  label: shortText,
  outcome: z.enum(['best', 'acceptable', 'wrong'], 'must be one of: best, acceptable, wrong'),
  rationale: bodyText,
  nextStepId: slugId.nullable().optional(),
});

const decisionSchema = z.strictObject({
  id: slugId,
  prompt: bodyText,
  objectiveIds: z.array(objectiveId).min(1, 'each decision needs at least 1 objective id'),
  options: z.array(optionSchema).min(2, 'each decision needs at least 2 options').max(6, 'each decision has at most 6 options'),
});

const stepSchema = z.strictObject({
  id: slugId,
  kind: z.enum(CASE_STUDY_STEP_KINDS, 'must be one of the 8 case study step kinds'),
  title: shortText,
  narrative: bodyText,
  objectiveIds: z.array(objectiveId).min(1, 'each step needs at least 1 objective id'),
  findings: z.array(findingSchema).min(1, 'each step needs at least 1 finding entry'),
  eventKind: z.enum(['common', 'uncommon'], 'must be one of: common, uncommon').optional(),
  decision: decisionSchema,
  nextStepId: slugId.nullable(),
});

function duplicates(values: readonly string[]): string[] {
  const seen = new Set<string>();
  const repeated = new Set<string>();
  for (const value of values) {
    if (seen.has(value)) repeated.add(value);
    seen.add(value);
  }
  return [...repeated];
}

function stepTransitions(step: CaseStudy['steps'][number]): Array<string | null> {
  const targets = new Set<string | null>([step.nextStepId]);
  for (const option of step.decision.options) {
    if (option.nextStepId !== undefined) targets.add(option.nextStepId);
  }
  return [...targets];
}

/** Return missing required step kinds for a complete 8-stage case study. */
export function missingCaseStudyStepKinds(study: Pick<CaseStudy, 'steps'>): CaseStudyStepKind[] {
  const present = new Set(study.steps.map((step) => step.kind));
  return CASE_STUDY_STEP_KINDS.filter((kind) => !present.has(kind));
}

/** Validate referential integrity, branching graph, and objective coverage across a case study. */
export function caseStudyProblems(study: CaseStudy): string[] {
  const problems: string[] = [];

  for (const dup of duplicates(study.objectiveIds)) {
    problems.push(`objective id "${dup}" is repeated at case study level`);
  }
  const declaredObjectives = new Set(study.objectiveIds);

  for (const dup of duplicates(study.steps.map((s) => s.id))) {
    problems.push(`step id "${dup}" is repeated`);
  }
  const stepsById = new Map(study.steps.map((step) => [step.id, step]));

  if (!stepsById.has(study.initialStepId)) {
    problems.push(`initialStepId "${study.initialStepId}" does not match any step`);
  }

  for (const dup of duplicates(study.steps.map((s) => s.decision.id))) {
    problems.push(`decision id "${dup}" is repeated`);
  }

  for (const step of study.steps) {
    for (const id of step.objectiveIds) {
      if (!declaredObjectives.has(id)) {
        problems.push(`step "${step.id}" names undeclared objective "${id}"`);
      }
    }
    for (const id of step.decision.objectiveIds) {
      if (!declaredObjectives.has(id)) {
        problems.push(`decision "${step.decision.id}" names undeclared objective "${id}"`);
      }
    }
    for (const dup of duplicates(step.findings.map((f) => f.id))) {
      problems.push(`step "${step.id}" repeats finding id "${dup}"`);
    }
    for (const dup of duplicates(step.decision.options.map((o) => o.id))) {
      problems.push(`decision "${step.decision.id}" repeats option id "${dup}"`);
    }
    if (!step.decision.options.some((o) => o.outcome === 'best')) {
      problems.push(`decision "${step.decision.id}" needs at least one option with outcome "best"`);
    }
    if (step.nextStepId === step.id) {
      problems.push(`step "${step.id}" branches directly to itself`);
    } else if (step.nextStepId !== null && !stepsById.has(step.nextStepId)) {
      problems.push(`step "${step.id}" points to missing nextStepId "${step.nextStepId}"`);
    }
    for (const option of step.decision.options) {
      if (option.nextStepId === step.id) {
        problems.push(`option "${option.id}" in decision "${step.decision.id}" branches directly to its own step`);
      } else if (option.nextStepId !== undefined && option.nextStepId !== null && !stepsById.has(option.nextStepId)) {
        problems.push(`option "${option.id}" in decision "${step.decision.id}" points to missing nextStepId "${option.nextStepId}"`);
      }
    }
  }

  if (study.status !== 'draft') {
    const missing = missingCaseStudyStepKinds(study);
    if (missing.length > 0) {
      problems.push(`case study "${study.id}" (${study.status}) is missing step kinds: ${missing.join(', ')}`);
    }
  }

  if (stepsById.has(study.initialStepId)) {
    const reachable = new Set<string>();
    const queue = [study.initialStepId];
    while (queue.length > 0) {
      const id = queue.shift()!;
      if (reachable.has(id)) continue;
      reachable.add(id);
      const step = stepsById.get(id)!;
      for (const next of stepTransitions(step)) {
        if (next !== null && stepsById.has(next) && !reachable.has(next)) {
          queue.push(next);
        }
      }
    }
    for (const step of study.steps) {
      if (!reachable.has(step.id)) {
        problems.push(`step "${step.id}" is unreachable from initialStepId "${study.initialStepId}"`);
      }
    }

    // Backward BFS from terminal transitions (`next === null`) to verify every reachable step can finish.
    const reverse = new Map<string, string[]>();
    const canFinish = new Set<string>();
    const backQueue: string[] = [];
    for (const step of study.steps) {
      for (const next of stepTransitions(step)) {
        if (next === null) {
          if (!canFinish.has(step.id)) {
            canFinish.add(step.id);
            backQueue.push(step.id);
          }
        } else if (stepsById.has(next)) {
          const prevs = reverse.get(next) ?? [];
          prevs.push(step.id);
          reverse.set(next, prevs);
        }
      }
    }
    while (backQueue.length > 0) {
      const id = backQueue.shift()!;
      for (const prev of reverse.get(id) ?? []) {
        if (!canFinish.has(prev)) {
          canFinish.add(prev);
          backQueue.push(prev);
        }
      }
    }
    for (const id of reachable) {
      if (!canFinish.has(id)) {
        problems.push(`step "${id}" has no path to a terminal completion step`);
      }
    }
  }

  return problems;
}

export const caseStudySchema = z
  .strictObject({
    id: slugId,
    module: slugId,
    status: z.enum(['sample', 'draft', 'published'], 'must be one of: sample, draft, published'),
    label: shortText.optional(),
    title: shortText,
    summary: bodyText,
    objectiveIds: z.array(objectiveId).min(1, 'list at least 1 objective id'),
    patient: patientSchema,
    initialStepId: slugId,
    steps: z.array(stepSchema).min(1, 'needs at least 1 step'),
  })
  .superRefine((study, context) => {
    if (study.status === 'sample' && (!study.label || !study.label.toLowerCase().includes('sample'))) {
      context.addIssue({
        code: 'custom',
        path: ['label'],
        message: 'a sample case study needs a label containing "sample"',
      });
    }
    for (const message of caseStudyProblems(study)) {
      context.addIssue({ code: 'custom', message });
    }
  });
