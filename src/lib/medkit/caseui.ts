/**
 * Pure helpers for the case-study screens (src/islands/medkit/CaseStudy.tsx): turning what the student has chosen on
 * screen into the answer the engine checks, the rights tracker's state, and the words on the screen.
 */
import type { CaseStep, CaseStudyData, ClockData, DrugLabelData, LabelField, PatientBand, RightId, SiteId, StepAnswer } from './types';

/** What the student has chosen on one step, before it is checked. */
export interface StepUi {
  /** A picked card: label, syringe, patient, clock or option id. */
  id: string | null;
  /** The plunger reading on a draw-dose step. */
  value: number;
  /** Half tablets in the medicine cup. */
  halves: number;
  /** The tapped body site. */
  site: SiteId | null;
  /** "Everything matches", or the label part that does not. */
  verdict: 'match' | LabelField | null;
}

export const EMPTY_UI: StepUi = { id: null, value: 0, halves: 0, site: null, verdict: null };

/** The answer to hand in for this step, or null while nothing is chosen (Check stays disabled). */
export function answerFor(step: CaseStep, ui: StepUi): StepAnswer | null {
  switch (step.kind) {
    case 'pick-supply':
    case 'pick-syringe':
    case 'pick-patient':
    case 'pick-time':
    case 'pick-choice':
      return ui.id ? { kind: step.kind, id: ui.id } : null;
    case 'draw-dose':
      return ui.value > 0 ? { kind: 'draw-dose', value: ui.value } : null;
    case 'count-tablets':
      return ui.halves > 0 ? { kind: 'count-tablets', halves: ui.halves } : null;
    case 'pick-site':
      return ui.site ? { kind: 'pick-site', site: ui.site } : null;
    case 'check-label':
      return ui.verdict ? { kind: 'check-label', verdict: ui.verdict } : null;
  }
}

export interface TrackerItem {
  id: RightId;
  name: string;
  done: boolean;
  current: boolean;
}

/** The rights tracker: every right in the given order, done when the engine says so, current for the open step. */
export function trackerItems(rights: Array<{ id: RightId; name: string }>, done: readonly RightId[], current: RightId | null): TrackerItem[] {
  return rights.map((r) => ({ id: r.id, name: r.name, done: done.includes(r.id), current: r.id === current }));
}

const CHECK_WORDS = ['1', '2', '3'];

/** The caption over a label check, for example "Check 1 of 3 · Taking it from the drawer". */
export function checkCaption(check: 1 | 2 | 3, moment: string): string {
  return `Check ${CHECK_WORDS[check - 1]} of 3 · ${moment}`;
}

/** The end screen's headline. */
export function endLine(study: Pick<CaseStudyData, 'kind'>): string {
  return study.kind === 'three-checks' ? 'All three checks done.' : 'All seven rights checked.';
}

/** The end screen's count line, for example "6 of 8 steps right on the first try." */
export function firstTryLine(right: number, total: number): string {
  return `${right} of ${total} ${total === 1 ? 'step' : 'steps'} right on the first try.`;
}

/** The forward button's name: "Finish" on the last step. */
export function nextName(index: number, total: number): string {
  return index >= total - 1 ? 'Finish' : 'Next';
}

/** Feedback opener: an icon goes with it, so the words carry the meaning, not the colour. */
export function feedOpener(right: boolean): string {
  return right ? 'Correct.' : 'Not yet.';
}

/** Card names for screen readers (the picture shows the same thing). */
export function supplyName(l: DrugLabelData): string {
  return [l.generic, l.form, l.strength, l.contents, l.exp ? `expires ${l.exp}` : ''].filter(Boolean).join(', ');
}

export function patientName(p: PatientBand): string {
  return `${p.name}, born ${p.dob}`;
}

const FACE_NAME: Record<ClockData['face'], string> = { wall: 'Wall clock', watch: 'Wristwatch', digital: 'Digital clock' };

/** A clock card's name. A dial shows no AM or PM, so only the digital clock says it. */
export function clockName(c: ClockData): string {
  const h12 = c.hour24 % 12 === 0 ? 12 : c.hour24 % 12;
  const mm = String(c.minute).padStart(2, '0');
  const suffix = c.face === 'digital' ? (c.hour24 < 12 ? ' AM' : ' PM') : '';
  return `${FACE_NAME[c.face]} showing ${h12}:${mm}${suffix}`;
}

/**
 * Roving focus in a choice grid, as native radio buttons move: arrows step through the cards in reading order and wrap,
 * Home and End jump to the ends. Returns null for any other key.
 */
export function moveIndex(i: number, key: string, n: number): number | null {
  if (n <= 0) return null;
  if (key === 'ArrowRight' || key === 'ArrowDown') return (i + 1) % n;
  if (key === 'ArrowLeft' || key === 'ArrowUp') return (i - 1 + n) % n;
  if (key === 'Home') return 0;
  if (key === 'End') return n - 1;
  return null;
}
