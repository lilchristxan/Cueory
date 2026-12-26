/**
 * The shape of the labeled sample problems in content/samples/math-practice.json, and the small pure checks each
 * question page makes on them. Every drug, dose and patient in the samples is a made-up sample held for nurse review;
 * real problems come from Christian's private content store, never from this repository.
 */
import type { CaseOrder, DrugLabelData, PatientBand } from '../medkit/types';
import { formatRounded, isBadNumberFormat, sameAnswer, type RoundUnit, type RoundingSettings } from './rounding';

export type ActivityId = 'step-builder' | 'measure-it' | 'pump' | 'is-this-safe' | 'quiz';
export const ACTIVITY_IDS: readonly ActivityId[] = ['step-builder', 'measure-it', 'pump', 'is-this-safe', 'quiz'];

export interface Quantity { value: string; unit: string }
/** A fraction tile: n over d, for example 500 mg over 1. */
export interface Factor { n: Quantity; d: Quantity }
export interface LabelCard { tag: string; name: string; sub?: string; strength?: string; note?: string }
export interface Progress { word: string; n: number; total: number }
export interface OrderRow { k: string; v: string; bold?: boolean }

/** Sample handwriting on the board (wiped with it): lines of text, and which one is circled. */
export interface Scratch { lines: Array<{ t: string; c: 0 | 1 }>; circle: number }

/** The order as it reads on a chart (made-up sample patient, drug and prescriber). Shown on the pre-test; the practice pages keep their order rows. */
export interface ChartData { patient: PatientBand; order: CaseOrder; now: string }

interface Base {
  id: string;
  scratch: Scratch;
  kicker: string;
  /** The small text at the right of the box's top line (for example "injections · module 6 preview"). */
  trail?: string;
  progress?: Progress;
  order: OrderRow[];
  /** The order on a chart, for the pre-test question card (src/islands/PretestOrder.tsx). Interim: the paper chart design is still being reviewed and will replace it. */
  chart?: ChartData;
  /** The label of the drug on hand, drawn by the shared drug label (src/islands/medkit/DrugLabel.tsx). Where there is one, "On hand" comes from it. */
  drugLabel?: DrugLabelData;
}

export interface StepProblem extends Base {
  activity: 'step-builder';
  label: LabelCard;
  given: Factor;
  tray: Array<{ id: string; factor: Factor }>;
  /** The id of the factor that makes the units cancel. */
  rightFactor: string;
  /** The exact result, and the unit it is in. */
  result: number;
  unit: string;
  units: string[];
  roundUnit: RoundUnit;
  feedRight: string;
  feedWrong: string;
  methods: Array<{ name: string; line: string }>;
}

export interface SyringeProblem extends Base {
  activity: 'measure-it';
  label: LabelCard;
  alert: string;
  /** The dose in hundredths of a mL, and where the plunger starts. */
  targetV: number;
  startV: number;
  setup: string;
  idle: string;
  feedRight: string;
}

export interface PumpProblem extends Base {
  activity: 'pump';
  /** Total volume (mL), hours, and the tubing's drops per mL. */
  volume: number;
  hours: number;
  dropFactor: number;
  notes: { pump: string; gravity: string; drop: string; bedside: string; checkLine: string; mathLine: string; gttLine: string };
  /** What the sample board shows typed in (the rendering's state). */
  feedRight: string;
}

export interface SafeProblem extends Base {
  activity: 'is-this-safe';
  patient: { name: string; tag: string; cells: Array<{ k: string; v: string }> };
  mar: { due: string; med: string; dose: string; route: string; freq: string; slots: Array<{ t: string; due: boolean }> };
  reference: string;
  referenceStrong: string;
  steps: Array<{ t: string; m: string }>;
  mathNote: string;
  options: string[];
  rightIndex: number;
  why: string[];
}

export interface QuizProblem extends Base {
  activity: 'quiz';
  art: { name: string; note: string };
  choices: string[];
  rightIndex: number;
  crossed: number[];
  feedRight: string;
  feedWrong: string;
}

export type Problem = StepProblem | SyringeProblem | PumpProblem | SafeProblem | QuizProblem;

export interface PracticeSamples {
  id: string;
  status: 'sample';
  label: string;
  modules: Array<{ slug: string; number: string; name: string }>;
  activities: Record<ActivityId, { name: string }>;
  problems: Record<ActivityId, Problem>;
  pages: Array<{ module: string; activity: ActivityId }>;
}

export const factorText = (f: Factor): string => {
  const q = (x: Quantity) => (x.unit ? `${x.value} ${x.unit}` : x.value);
  return `${q(f.n)} ⁄ ${q(f.d)}`;
};

/** The unit of the given tile's top cancels with the bottom of the placed one (so only the other unit is left). */
export function unitsCancel(given: Factor, placed: Factor | undefined): boolean {
  return !!placed && !!given.n.unit && given.n.unit === placed.d.unit;
}

/** What is left after cancelling: the placed tile's top unit when the units cancel. */
export function unitLeft(given: Factor, placed: Factor | undefined): string | null {
  return placed && unitsCancel(given, placed) ? placed.n.unit : null;
}

export interface StepAttempt { placedId: string | null; typed: string; unit: string }
/** 'format' means the typed number is malformed (such as "1,0"): it is not marked wrong, the student is asked to check it. */
export type StepVerdict = 'idle' | 'right' | 'wrong' | 'format';

/** Step builder: right when the right factor is placed, the number matches the course rounding, and the unit is the one left. */
export function checkStep(p: StepProblem, a: StepAttempt, settings: RoundingSettings): StepVerdict {
  if (!a.placedId && !a.typed.trim()) return 'idle';
  if (isBadNumberFormat(a.typed)) return 'format';
  if (a.placedId !== p.rightFactor) return 'wrong';
  if (a.unit !== p.unit) return 'wrong';
  return sameAnswer(a.typed, p.result, settings[p.roundUnit]) ? 'right' : 'wrong';
}

/** Pump keypad: digits and one decimal point, no more than 6 characters, "C" clears. */
export function pumpKey(typed: string, k: string): string {
  if (k === 'C') return '';
  if (k === '<') return typed.slice(0, -1);
  if (k === '.' && typed.includes('.')) return typed;
  if (!/^[0-9.]$/.test(k) || typed.length >= 6) return typed;
  return k === '.' && typed === '' ? '0.' : typed === '0' && k !== '.' ? k : typed + k;
}

/** mL per hour from volume and hours, and drops per minute from that rate. */
export function pumpRate(p: PumpProblem): number {
  return p.volume / p.hours;
}
export function pumpDrops(p: PumpProblem): number {
  return (pumpRate(p) * p.dropFactor) / 60;
}

export interface PumpAttempt { rate: string; gtt: string }
export type PumpVerdict = 'idle' | 'right' | 'rate' | 'gtt' | 'both';

/** Check both answers the course way: the pump rate in mL/hr and the drops per minute, each rounded as the settings say. */
export function checkPump(p: PumpProblem, a: PumpAttempt, settings: RoundingSettings): PumpVerdict {
  if (!a.rate.trim() && !a.gtt.trim()) return 'idle';
  const rateOk = sameAnswer(a.rate, pumpRate(p), settings.mlhr);
  const gttOk = sameAnswer(a.gtt, pumpDrops(p), settings.gtt);
  if (rateOk && gttOk) return 'right';
  if (!rateOk && !gttOk) return 'both';
  return rateOk ? 'gtt' : 'rate';
}

/** The number text the sample shows for drops per minute under the current setting (31.25 with whole numbers is "31"). */
export function dropsText(p: PumpProblem, settings: RoundingSettings): string {
  return formatRounded(pumpDrops(p), settings.gtt);
}
export function rateText(p: PumpProblem, settings: RoundingSettings): string {
  return formatRounded(pumpRate(p), settings.mlhr);
}

/** A number as plain text with up to four decimals and thousands commas ("31.25", "1,000"). */
function plain(n: number): string {
  return n.toLocaleString('en-US', { maximumFractionDigits: 4 });
}

/**
 * The worked lines and the "right" feedback for a pump problem, built from the same rounding settings checkPump uses,
 * so the shown result never disagrees with the answer the checker accepts.
 */
export function pumpWorked(p: PumpProblem, settings: RoundingSettings): { mathLine: string; gttLine: string; drop: string; bedside: string; checkLine: string; feedRight: string } {
  const rate = pumpRate(p);
  const drops = pumpDrops(p);
  const rateShown = rateText(p, settings);
  const gttShown = dropsText(p, settings);
  const rateMode = settings.mlhr;
  const gttMode = settings.gtt;
  const rateLine = rateMode === 'whole' && Number.isInteger(rate) ? plain(rate) : `${plain(rate)} → ${rateShown}`;
  return {
    mathLine: `${plain(p.volume)} mL ÷ ${plain(p.hours)} hr = ${rateLine} mL/hr`,
    gttLine: `${plain(rate)} mL/hr × ${plain(p.dropFactor)} gtt/mL ÷ 60 min = ${plain(drops)} → ${gttShown} gtt/min`,
    drop: gttMode === 'whole' ? "You can't give part of a drop, so round to a whole number." : 'Round to the nearest tenth, the way your rounding settings say.',
    bedside: `At the bedside: that is about ${Math.round(drops / 4)} drops every 15 seconds.`,
    checkLine: `Check: ${plain(rate)} mL/hr × ${plain(p.hours)} hr = ${plain(p.volume)} mL`,
    feedRight: `<strong>both are right.</strong> ${rateShown} mL/hr on the pump and ${gttShown} drops a minute by gravity.`,
  };
}
