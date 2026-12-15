import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { findProtectedFields } from '../../scripts/check-sample-content';
import { caseStudyProblems, caseStudySchema, missingCaseStudyStepKinds } from '../../src/content/case-study-schema';
import { CASE_STUDY_STEP_KINDS, CASE_STUDY_STEP_LABELS, type CaseStudy } from '../../src/islands/casestudy.types';

const raw = JSON.parse(readFileSync(new URL('../../content/samples/case-study.sample.json', import.meta.url), 'utf8')) as unknown;
const parsed: CaseStudy = caseStudySchema.parse(raw);

describe('case study schema and sample (r1, #1565)', () => {
  it('defines all 8 step kinds in clinical order with readable labels', () => {
    expect(CASE_STUDY_STEP_KINDS).toEqual([
      'arrival-triage',
      'assessment',
      'diagnostics',
      'diagnosis-priorities',
      'plan-interventions',
      'stay-events',
      'evaluation-trends',
      'discharge-teaching',
    ]);
    for (const kind of CASE_STUDY_STEP_KINDS) {
      expect(CASE_STUDY_STEP_LABELS[kind].length).toBeGreaterThan(3);
    }
  });

  it('validates the labeled sample across all 8 step kinds, decisions, rationales, branching, and objectives', () => {
    expect(parsed.status).toBe('sample');
    expect(parsed.label?.toLowerCase()).toContain('sample');
    expect(missingCaseStudyStepKinds(parsed)).toEqual([]);
    expect(caseStudyProblems(parsed)).toEqual([]);
    expect(findProtectedFields(raw)).toEqual([]);

    const stayEvents = parsed.steps.filter((s) => s.kind === 'stay-events');
    expect(stayEvents.map((s) => s.eventKind).sort()).toEqual(['common', 'uncommon']);

    const branchStep = parsed.steps.find((s) => s.kind === 'plan-interventions');
    expect(branchStep?.decision.options.some((o) => o.nextStepId === 'step-06a-common-event')).toBe(true);
    expect(branchStep?.decision.options.some((o) => o.nextStepId === 'step-06b-uncommon-event')).toBe(true);
  });

  it('requires a sample label containing "sample" when status is sample', () => {
    const clone = structuredClone(parsed);
    clone.label = 'final version';
    expect(caseStudySchema.safeParse(clone).success).toBe(false);
  });

  it('rejects missing initial steps, duplicate ids, self-loops, missing branch targets, and unreachable steps', () => {
    const badInitial = structuredClone(parsed);
    badInitial.initialStepId = 'missing-step';
    expect(caseStudySchema.safeParse(badInitial).success).toBe(false);

    const dupStep = structuredClone(parsed);
    dupStep.steps[1]!.id = dupStep.steps[0]!.id;
    expect(caseStudySchema.safeParse(dupStep).success).toBe(false);

    const selfLoop = structuredClone(parsed);
    selfLoop.steps[0]!.nextStepId = selfLoop.steps[0]!.id;
    expect(caseStudySchema.safeParse(selfLoop).success).toBe(false);

    const missingBranch = structuredClone(parsed);
    missingBranch.steps[0]!.decision.options[0]!.nextStepId = 'ghost-step';
    expect(caseStudySchema.safeParse(missingBranch).success).toBe(false);

    const unreachable = structuredClone(parsed);
    unreachable.steps[4]!.decision.options = unreachable.steps[4]!.decision.options.map((o) => ({
      ...o,
      nextStepId: 'step-06a-common-event',
    }));
    expect(caseStudySchema.safeParse(unreachable).success).toBe(false);
  });

  it('rejects decisions without a best option, undeclared objectives, endless cycles, and incomplete published studies', () => {
    const noBest = structuredClone(parsed);
    noBest.steps[0]!.decision.options = noBest.steps[0]!.decision.options.map((o) => ({
      ...o,
      outcome: 'wrong',
    }));
    expect(caseStudySchema.safeParse(noBest).success).toBe(false);

    const badObjective = structuredClone(parsed);
    badObjective.steps[0]!.decision.objectiveIds = ['undeclared-obj'];
    expect(caseStudySchema.safeParse(badObjective).success).toBe(false);

    const noExit = structuredClone(parsed);
    for (const step of noExit.steps) {
      step.nextStepId = noExit.steps[0]!.id;
      for (const option of step.decision.options) delete option.nextStepId;
    }
    noExit.steps[0]!.nextStepId = noExit.steps[1]!.id;
    expect(caseStudySchema.safeParse(noExit).success).toBe(false);

    const missingKind = structuredClone(parsed);
    missingKind.status = 'published';
    missingKind.steps = missingKind.steps.filter((s) => s.kind !== 'diagnostics');
    expect(caseStudySchema.safeParse(missingKind).success).toBe(false);
  });
});
