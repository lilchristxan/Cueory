/** Step categories of a unfolding patient case study, in clinical sequence (#1565). */
export const CASE_STUDY_STEP_KINDS = [
  'arrival-triage',
  'assessment',
  'diagnostics',
  'diagnosis-priorities',
  'plan-interventions',
  'stay-events',
  'evaluation-trends',
  'discharge-teaching',
] as const;

export type CaseStudyStepKind = (typeof CASE_STUDY_STEP_KINDS)[number];

export const CASE_STUDY_STEP_LABELS: Readonly<Record<CaseStudyStepKind, string>> = {
  'arrival-triage': 'Arrival and Triage',
  assessment: 'Assessment',
  diagnostics: 'Diagnostics',
  'diagnosis-priorities': 'Diagnosis and Priorities',
  'plan-interventions': 'Plan and Interventions',
  'stay-events': 'Events During the Stay',
  'evaluation-trends': 'Evaluation and Trends',
  'discharge-teaching': 'Discharge and Teaching',
};

export type CaseStudyStatus = 'sample' | 'draft' | 'published';

export type CaseStudyFindingKind =
  | 'vital'
  | 'subjective'
  | 'objective'
  | 'lab'
  | 'imaging'
  | 'order'
  | 'medication'
  | 'event'
  | 'note';

export type CaseStudyFindingFlag = 'normal' | 'abnormal' | 'critical';

export interface CaseStudyFinding {
  id: string;
  kind: CaseStudyFindingKind;
  label: string;
  value: string;
  detail?: string;
  flag?: CaseStudyFindingFlag;
}

export type CaseStudyOptionOutcome = 'best' | 'acceptable' | 'wrong';

export interface CaseStudyDecisionOption {
  id: string;
  label: string;
  outcome: CaseStudyOptionOutcome;
  /** Simple explanation shown after selecting this option (why-right or why-wrong). */
  rationale: string;
  /** Optional branch target overriding step.nextStepId (`null` ends the case). */
  nextStepId?: string | null;
}

export interface CaseStudyDecision {
  id: string;
  prompt: string;
  objectiveIds: readonly string[];
  options: readonly CaseStudyDecisionOption[];
}

export interface CaseStudyStep {
  id: string;
  kind: CaseStudyStepKind;
  title: string;
  narrative: string;
  objectiveIds: readonly string[];
  findings: readonly CaseStudyFinding[];
  /** Distinguishes routine vs less-common high-yield stay events (#1565 step 6). */
  eventKind?: 'common' | 'uncommon';
  decision: CaseStudyDecision;
  /** Default step after this decision when the selected option sets no branch target (`null` finishes). */
  nextStepId: string | null;
}

export interface CaseStudyPatient {
  id: string;
  displayName: string;
  ageYears: number;
  setting: string;
  chiefComplaint: string;
  historySummary: string;
  allergies: readonly string[];
}

export interface CaseStudy {
  id: string;
  module: string;
  status: CaseStudyStatus;
  label?: string;
  title: string;
  summary: string;
  objectiveIds: readonly string[];
  patient: CaseStudyPatient;
  initialStepId: string;
  steps: readonly CaseStudyStep[];
}
