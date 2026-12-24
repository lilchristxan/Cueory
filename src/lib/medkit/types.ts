/**
 * Medication kit: the shared shapes for the nursing math case studies, where a student works through the rights of
 * medication administration one step at a time (the drug on the order, the syringe, the dose, the patient, the time
 * and the site) and the three label checks.
 *
 * Every drug, dose and patient in content/samples/math-cases.json is a made-up sample held for nurse review. Real cases
 * come from Christian's private content store, never from this repository.
 */

export type DoseUnit = 'mg' | 'mcg' | 'g' | 'units' | 'mEq' | 'mL';

/** Marks printed on a label besides the name and strength. */
export type LabelMark = 'rx-only' | 'extended-release' | 'do-not-crush' | 'single-dose' | 'multi-dose' | 'high-alert' | 'refrigerate';

/** The label's colour band. Styling only: the band never carries meaning by itself. */
export type LabelBand = 'blue' | 'green' | 'purple' | 'red' | 'orange' | 'teal' | 'grey';

export type ContainerKind = 'vial' | 'bottle' | 'blister';

/** A drug label as printed on a vial, bottle or blister card. All of it is data; none of it is a real product. */
export interface DrugLabelData {
  id: string;
  /** Generic (nonproprietary) name, printed largest, for example "samplamide". */
  generic: string;
  /** Dosage form line, for example "Injection", "Tablets", "Extended-Release Tablets", "for Oral Suspension". */
  form: string;
  /** Strength as printed, for example "5,000 units/mL", "250 mg/5 mL" or "25 mg". */
  strength: string;
  /** Optional second strength line, for example "(1 mg/mL)". */
  strengthNote?: string;
  /** Route line, for example "For subcutaneous use" or "For oral use". */
  route: string;
  /** What the container holds, for example "1 mL single-dose vial" or "100 tablets". */
  contents: string;
  /** Made-up National Drug Code, for example "0000-0000-00". */
  ndc: string;
  lot: string;
  /** Expiry as printed, month and year, for example "01/2080". */
  exp: string;
  storage?: string;
  marks: LabelMark[];
  band: LabelBand;
  /** Made-up manufacturer line. Never a real company. */
  maker: string;
  container: ContainerKind;
  /** The strength as numbers, for the math: `amount` of drug in every `per`. */
  amount: { value: number; unit: DoseUnit };
  per: { value: number; unit: 'mL' | 'tablet' | 'capsule' };
}

export type SyringeId = 'tb-1ml' | 'std-3ml' | 'std-5ml' | 'std-10ml' | 'insulin-100u' | 'insulin-50u' | 'insulin-30u';

export interface SyringeSpec {
  id: SyringeId;
  /** Shown under the picture, for example "3 mL". */
  name: string;
  /** Full name for screen readers, for example "3 mL syringe". */
  longName: string;
  capacity: number;
  unit: 'mL' | 'units';
  /** The smallest graduation, in `unit`. */
  step: number;
  /** A number is printed at every multiple of this, in `unit`. */
  numberEvery: number;
  /** Decimal places in a reading, for example 2 for the 1 mL syringe ("0.45 mL") and 0 for insulin ("12 units"). */
  decimals: number;
  kind: 'luer' | 'insulin';
}

/** A hospital identification band. */
export interface PatientBand {
  id: string;
  /** As printed on the band: "LAST, First M." */
  name: string;
  /** Date of birth as printed: MM/DD/YYYY. */
  dob: string;
  mrn: string;
  allergies: string[];
  room?: string;
}

/** A clock or watch showing one time of day. */
export interface ClockData {
  id: string;
  hour24: number;
  minute: number;
  /** A round wall clock, a wristwatch, or a digital clock that reads in 12-hour time with AM or PM. */
  face: 'wall' | 'watch' | 'digital';
}

export type PillColor = 'white' | 'pink' | 'yellow' | 'blue' | 'green' | 'orange';

export interface PillSpec {
  shape: 'round' | 'oval' | 'capsule';
  color: PillColor;
  /** The second half of a two-piece capsule. */
  color2?: PillColor;
  /** A score line the tablet can be split along. */
  scored: boolean;
  imprint?: string;
}

/**
 * Injection sites on the body map. Left and right are always the patient's own left and right: in the front view the
 * patient's left is on the viewer's right.
 */
export type SiteId =
  | 'deltoid-left' | 'deltoid-right'
  | 'vastus-lateralis-left' | 'vastus-lateralis-right'
  | 'ventrogluteal-left' | 'ventrogluteal-right'
  | 'abdomen-left' | 'abdomen-right'
  | 'upper-arm-back-left' | 'upper-arm-back-right'
  | 'thigh-front-left' | 'thigh-front-right';

export type BodyView = 'front' | 'back';

/** The rights a case walks through. The names shown to students come from the case file, not from code. */
export type RightId = 'patient' | 'medication' | 'dose' | 'route' | 'time' | 'reason' | 'documentation';

/** The prescriber's order as it reads on the chart. */
export interface CaseOrder {
  drug: string;
  /** The dose as written, for example "7,500 units" or "37.5 mg". */
  doseText: string;
  dose: { value: number; unit: DoseUnit };
  /** The route as written, for example "IM", "subcut" or "PO". */
  route: string;
  /** The site, when the order names one. */
  site?: SiteId;
  frequency: string;
  /** Due time in 24-hour time with no colon, for example "2100". */
  scheduled: string;
  indication: string;
  prescriber: string;
}

interface StepBase {
  id: string;
  /** Which right this step checks. */
  right: RightId;
  /** A short heading, for example "Pick the medication". */
  title: string;
  /** The one-sentence question. */
  prompt: string;
  feedRight: string;
  feedWrong: string;
}

/** Pick the container whose label matches the order. `options` and `answer` are label ids. */
export interface PickSupplyStep extends StepBase { kind: 'pick-supply'; options: string[]; answer: string }
/** Pick the syringe that measures this dose best. */
export interface PickSyringeStep extends StepBase { kind: 'pick-syringe'; options: SyringeId[]; answer: SyringeId }
/** Pull the plunger to the dose. `target` is in the syringe's own unit. `label` is the label id the dose is drawn from. */
export interface DrawDoseStep extends StepBase { kind: 'draw-dose'; syringe: SyringeId; label: string; target: number }
/**
 * Put the dose in the medicine cup, splitting a tablet where the tablet allows it. `targetHalves` counts half tablets
 * (3 means one and a half). It is null when this supply cannot give the dose (the tablet must not be split): then the
 * right move is to hold the dose and ask, and `holdText` is the wording of that choice.
 */
export interface CountTabletsStep extends StepBase { kind: 'count-tablets'; label: string; pill: PillSpec; splittable: boolean; targetHalves: number | null; holdText: string; splitRefused: string }
/** Pick the patient whose band matches the chart. `options` and `answer` are patient ids. */
export interface PickPatientStep extends StepBase { kind: 'pick-patient'; options: string[]; answer: string }
/** Pick the clock that shows the time the dose is due. `answer` is a clock id. */
export interface PickTimeStep extends StepBase { kind: 'pick-time'; clocks: ClockData[]; answer: string }
/** Tap the site on the body. Any id in `answer` is right. */
export interface PickSiteStep extends StepBase { kind: 'pick-site'; view: BodyView; answer: SiteId[] }
/** A plain multiple-choice step (the reason, the route by mouth, the chart entry). */
export interface PickChoiceStep extends StepBase { kind: 'pick-choice'; options: Array<{ id: string; text: string }>; answer: string }
/**
 * One of the three label checks. The student compares the label with the order and says it matches, or taps the part
 * that does not. `mismatch` is null when everything matches.
 */
export type LabelField = 'drug' | 'strength' | 'form' | 'route' | 'exp';
export interface CheckLabelStep extends StepBase { kind: 'check-label'; check: 1 | 2 | 3; moment: string; label: string; mismatch: LabelField | null }

export type CaseStep = PickSupplyStep | PickSyringeStep | DrawDoseStep | CountTabletsStep | PickPatientStep | PickTimeStep | PickSiteStep | PickChoiceStep | CheckLabelStep;

/** What the student hands in for a step. */
export type StepAnswer =
  | { kind: 'pick-supply' | 'pick-syringe' | 'pick-patient' | 'pick-time' | 'pick-choice'; id: string }
  | { kind: 'draw-dose'; value: number }
  | { kind: 'count-tablets'; halves: number }
  | { kind: 'count-tablets'; hold: true }
  | { kind: 'pick-site'; site: SiteId }
  | { kind: 'check-label'; verdict: 'match' | LabelField };

export interface CaseStudyData {
  id: string;
  /** The course module's slug, for example "injections-syringes". */
  module: string;
  title: string;
  kind: 'injection' | 'oral' | 'three-checks';
  /** The id of the patient the order is for. */
  patient: string;
  order: CaseOrder;
  /** The time on the unit's clock as the case opens, 24-hour, for example "2045". */
  now: string;
  steps: CaseStep[];
}

export interface CaseSamples {
  id: 'sample-math-cases';
  status: 'sample';
  label: 'sample, held for nurse review';
  /** The rights in the order the tracker shows them, with the names students see. */
  rights: Array<{ id: RightId; name: string }>;
  labels: DrugLabelData[];
  patients: PatientBand[];
  cases: CaseStudyData[];
}
