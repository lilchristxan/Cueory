/**
 * The Cueory study set, version 1: one file every study tool reads and writes (docs/proposals/one-study-app.md,
 * sections 3.1 to 3.3). Types and limits only; `validate.ts` checks untrusted data against them.
 *
 * Fields that a kind borrows from an existing engine reuse that engine's own types, so the two can never drift apart:
 * diagram shapes and links (`islands/diagram.ts`), the math activities (`lib/math-board/problems.ts`) and the case
 * records (`lib/medkit/types.ts`).
 */
import type { Link, Shape } from '../islands/diagram';
import type { ActivityId, OrderRow, Progress } from '../lib/math-board/problems';
import type { RoundUnit } from '../lib/math-board/rounding';
import type {
  BodyView, CaseOrder, ClockData, ContainerKind, DoseUnit, DrugLabelData, LabelBand, LabelMark, PatientBand, PillColor,
  PillSpec, RightId,
} from '../lib/medkit/types';

export const FORMAT = 'cueory-study-set';
export const VERSION = 1;

const range = (min: number, max: number) => ({ min, max });

export const LIMITS = {
  set: {
    id: { min: 8, max: 64 },
    title: { min: 1, max: 120 },
    description: { min: 0, max: 500 },
    items: { min: 0, max: 2000 },
  },
  item: {
    id: { min: 1, max: 64 },
    hint: { min: 0, max: 300 },
  },
  term: {
    front: { min: 1, max: 600 },
    back: { min: 1, max: 1200 },
  },
  mcq: {
    stem: { min: 1, max: 1000 },
    choices: { min: 2, max: 8 },
    choiceText: { min: 1, max: 300 },
    // Not written out: the built-site check reads a literal field called "rationale" as answer data.
    rationale: range(0, 1000),
    choiceRationale: { min: 0, max: 600 },
  },
  cloze: {
    text: { min: 1, max: 500 },
    distractors: { min: 0, max: 8 },
    distractor: { min: 1, max: 200 },
  },
  sort: {
    groups: { min: 2, max: 4 },
    entries: { min: 4, max: 12 },
  },
  note: {
    title: { min: 1, max: 200 },
  },
} as const;

/** Set ids: lowercase letters, digits and dashes. */
export const SET_ID_PATTERN = /^[a-z0-9-]+$/;
/** Item ids: letters, digits, dot, underscore and dash. */
export const ITEM_ID_PATTERN = /^[A-Za-z0-9._-]+$/;
/** `mcq` choice ids, in order. */
export const CHOICE_IDS = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'] as const;

export const ITEM_KINDS = ['term', 'mcq', 'cloze', 'occlusion', 'sort', 'diagram', 'math', 'case', 'note'] as const;
export const ITEM_STATUSES = ['draft', 'sample', 'published'] as const;
/** `bank` is never accepted from a file (section 3.2). */
export const AUTHOR_ORIGINS = ['user', 'cueory-sample'] as const;
export const ANSWER_TYPES = ['single', 'multiple'] as const;
export const MASK_SHAPES = ['rect', 'ellipse', 'polygon'] as const;
export const OCCLUSION_MODES = ['all', 'one'] as const;
export const CASE_KINDS = ['injection', 'oral', 'three-checks'] as const;
export const CASE_STEP_KINDS = [
  'pick-supply', 'pick-syringe', 'draw-dose', 'count-tablets', 'pick-patient', 'pick-time', 'pick-site', 'pick-choice',
  'check-label',
] as const;

/**
 * Answer fields of a `math` item. They belong in `solution{}`, never on the item itself. The dose of `measure-it` is
 * `targetV` in the engine (`lib/math-board/problems.ts`); `target` is the plan's name for it, so it is refused too.
 * `scratch` is the sample handwriting, which shows the working and the answer.
 */
export const MATH_ANSWER_FIELDS = ['rightFactor', 'result', 'target', 'targetV', 'rightIndex', 'feedRight', 'feedWrong', 'why', 'scratch'] as const;
/**
 * The fields of each activity that work the answer out, as they are when empty. The format requires the fields, so a set
 * that is not a sample has them empty: `adapters/math.ts` empties them and the validator refuses them filled in.
 */
export const MATH_WORKING: Readonly<Record<ActivityId, { readonly [field: string]: '' | readonly [] | { readonly [field: string]: '' } }>> = {
  'step-builder': { methods: [] },
  'measure-it': { setup: '' },
  pump: { notes: { drop: '', bedside: '', checkLine: '', mathLine: '', gttLine: '' } },
  'is-this-safe': { steps: [] },
  // A crossed-out choice is one the problem says is wrong.
  quiz: { crossed: [] },
};
/**
 * Answer fields of a case step (the shape in `lib/medkit/types.ts`), with the two explanations, which say the answer. They
 * belong in the item's `solution{}`.
 */
export const CASE_STEP_ANSWER_FIELDS = ['answer', 'target', 'targetHalves', 'mismatch', 'feedRight', 'feedWrong'] as const;

/**
 * The fixed vocabularies of the engines' own types (`lib/math-board`, `lib/medkit/types.ts`), as lists the validator
 * can check against. `VocabulariesComplete` below fails the type check if an engine adds a value these lists lack.
 */
export const ROUND_UNITS = ['kg', 'oral', 'injUnder1', 'inj1Up', 'gtt', 'mlhr'] as const satisfies readonly RoundUnit[];
export const DOSE_UNITS = ['mg', 'mcg', 'g', 'units', 'mEq', 'mL'] as const satisfies readonly DoseUnit[];
export const PER_UNITS = ['mL', 'tablet', 'capsule'] as const satisfies readonly DrugLabelData['per']['unit'][];
export const LABEL_MARKS = [
  'rx-only', 'extended-release', 'do-not-crush', 'single-dose', 'multi-dose', 'high-alert', 'refrigerate',
] as const satisfies readonly LabelMark[];
export const LABEL_BANDS = ['blue', 'green', 'purple', 'red', 'orange', 'teal', 'grey'] as const satisfies readonly LabelBand[];
export const CONTAINER_KINDS = ['vial', 'bottle', 'blister'] as const satisfies readonly ContainerKind[];
export const PILL_SHAPES = ['round', 'oval', 'capsule'] as const satisfies readonly PillSpec['shape'][];
export const PILL_COLORS = ['white', 'pink', 'yellow', 'blue', 'green', 'orange'] as const satisfies readonly PillColor[];
export const CLOCK_FACES = ['wall', 'watch', 'digital'] as const satisfies readonly ClockData['face'][];
export const BODY_VIEWS = ['front', 'back'] as const satisfies readonly BodyView[];

type Covers<T, L extends readonly unknown[]> = [Exclude<T, L[number]>] extends [never] ? true : false;
type Assert<T extends true> = T;
export type VocabulariesComplete = [
  Assert<Covers<RoundUnit, typeof ROUND_UNITS>>, Assert<Covers<DoseUnit, typeof DOSE_UNITS>>,
  Assert<Covers<DrugLabelData['per']['unit'], typeof PER_UNITS>>, Assert<Covers<LabelMark, typeof LABEL_MARKS>>,
  Assert<Covers<LabelBand, typeof LABEL_BANDS>>, Assert<Covers<ContainerKind, typeof CONTAINER_KINDS>>,
  Assert<Covers<PillSpec['shape'], typeof PILL_SHAPES>>, Assert<Covers<PillColor, typeof PILL_COLORS>>,
  Assert<Covers<ClockData['face'], typeof CLOCK_FACES>>, Assert<Covers<BodyView, typeof BODY_VIEWS>>,
];

export type ItemKind = (typeof ITEM_KINDS)[number];
export type ItemStatus = (typeof ITEM_STATUSES)[number];
export type AuthorOrigin = (typeof AUTHOR_ORIGINS)[number];
export type ChoiceId = (typeof CHOICE_IDS)[number];
export type CaseStepKind = (typeof CASE_STEP_KINDS)[number];

/** Unknown fields are kept here, never dropped. */
export type Ext = Record<string, unknown>;

export interface SetScope {
  course: string;
  module: string;
  objectives: string[];
}

export interface Source {
  id: string;
  title: string;
  /** An `https://` address. */
  url: string;
  license: string;
}

export interface Asset {
  id: string;
  kind: 'image';
  /** A same-site path, for example `/learn/anatomy/house.svg`, or a student's own picture as a data address (`picture.ts`). */
  path: string;
  alt: string;
  width: number;
  height: number;
  credit: string;
}

export interface ItemBase {
  id: string;
  kind: string;
  status: ItemStatus;
  tags: string[];
  /** Optional module or objective override for this item. */
  scope?: { module?: string; objectives?: string[] };
  /** Ids in the set's `sources[]`. */
  sourceIds: string[];
  hint?: string;
  /** ISO 8601 UTC time, for example `2026-12-18T17:00:00Z`. */
  created: string;
  updated: string;
  /** The item this one was converted from. Set only by the conversion action. */
  derivedFrom?: string;
  ext?: Ext;
}

export interface TermItem extends ItemBase {
  kind: 'term';
  front: string;
  back: string;
  /** The word in `back` that the learn mode blanks out. */
  blank?: string;
  /** An asset id. */
  image?: string;
}

export interface McqChoice {
  id: ChoiceId;
  text: string;
}

export interface McqItem extends ItemBase {
  kind: 'mcq';
  stem: string;
  answerType: 'single' | 'multiple';
  choices: McqChoice[];
  /** Choice ids: exactly one for `single`, one or more for `multiple`. */
  answer: string[];
  rationale: string;
  /** Keyed by choice id. */
  choiceRationales: Record<string, string>;
  image?: string;
}

export interface ClozeItem extends ItemBase {
  kind: 'cloze';
  /** Text with one or more `[[word|alt|alt]]` blanks. */
  text: string;
  distractors: string[];
}

export interface Mask {
  id: string;
  shape: 'rect' | 'ellipse' | 'polygon';
  /** Fractions of the picture, 0 to 1. */
  x: number;
  y: number;
  w: number;
  h: number;
  points?: Array<{ x: number; y: number }>;
  /** A shared grouping key: masks with the same value form one card. Not a reference. */
  group?: string;
  answer?: string;
}

export interface OcclusionText {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  text: string;
}

export interface OcclusionItem extends ItemBase {
  kind: 'occlusion';
  /** An asset id. */
  asset: string;
  masks: Mask[];
  texts: OcclusionText[];
  mode: 'all' | 'one';
}

export interface SortItem extends ItemBase {
  kind: 'sort';
  groups: Array<{ id: string; name: string }>;
  entries: Array<{ id: string; text: string; group: string }>;
}

export interface DiagramItem extends ItemBase {
  kind: 'diagram';
  shapes: Shape[];
  links: Link[];
}

/**
 * A math practice problem. `activity` picks the engine, and the activity's own fields (for example `given` and `tray`
 * for the step builder) sit on the item as in `lib/math-board/problems.ts`. Answer fields live in `solution{}`, which
 * a file carries only when the set is a sample.
 */
export type MathItem = ItemBase & {
  kind: 'math';
  activity: ActivityId;
  order: OrderRow[];
  kicker: string;
  progress?: Progress;
  solution?: Record<string, unknown>;
} & { [field: string]: unknown };

/** A case step as in `lib/medkit/types.ts`, without its answer fields (those live in the item's `solution{}`). */
export type CaseStepData = {
  id: string;
  kind: CaseStepKind;
  right: RightId;
  prompt: string;
} & { [field: string]: unknown };

export interface CaseItem extends ItemBase {
  kind: 'case';
  title: string;
  caseKind: 'injection' | 'oral' | 'three-checks';
  /** 24-hour time as the case opens, for example `2045`. */
  now: string;
  /** An id in this item's `patients`. */
  patient: string;
  order: CaseOrder;
  patients: PatientBand[];
  labels: DrugLabelData[];
  rights: Array<{ id: RightId; name: string }>;
  steps: CaseStepData[];
  solution?: Record<string, unknown>;
}

export interface NoteItem extends ItemBase {
  kind: 'note';
  title: string;
  /** The notebook editor's document, or null. */
  doc: { type: 'doc'; [field: string]: unknown } | null;
  /** One of the notebook's course ids (`islands/notebook/pages.ts`). */
  courseId: string;
  /** Another top-level `note` in the set, with the same `courseId`. */
  parentId?: string;
  trashed?: boolean;
  /** ISO time, present only when `trashed`. */
  trashedAt?: string;
  provenance?: { path: string; title: string };
}

/** An item of a kind added after version 1. Kept verbatim and never dropped by a save. */
export interface UnknownItem extends ItemBase {
  [field: string]: unknown;
}

export type KnownItem = TermItem | McqItem | ClozeItem | OcclusionItem | SortItem | DiagramItem | MathItem | CaseItem | NoteItem;
export type StudyItem = KnownItem | UnknownItem;

export interface StudySet {
  format: typeof FORMAT;
  version: typeof VERSION;
  id: string;
  title: string;
  description: string;
  language: string;
  created: string;
  updated: string;
  author: { name: string; origin: AuthorOrigin };
  /** True only for labeled public samples. */
  sample: boolean;
  scope: SetScope;
  tags: string[];
  sources: Source[];
  assets: Asset[];
  items: StudyItem[];
  ext?: Ext;
}
