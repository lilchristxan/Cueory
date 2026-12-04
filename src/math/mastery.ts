/**
 * Med math skill mastery on the course page (D-pending, Christian 2026-12-02). One skill is one practice activity of one
 * unit (for example "step builder" in Oral Meds). Its level comes only from the answers saved on this device in the
 * adaptive record (src/scripts/adaptivestore.ts); with no answers there is no level, and nothing is ever guessed.
 *
 * The rule. A repeat of the same item is not new evidence, so first each item keeps only its latest answer (a tie in time
 * goes to the wrong answer). Answers dated in the future (a wrong clock) are ignored. Then, in time order:
 *   not started  no answers yet.
 *   attempted    answered, and the latest answer is wrong.
 *   familiar     the latest answer is right, but the last three items are not all right.
 *   proficient   the last three different items are all right.
 *   mastered     the last three different items are all right, answered on three different days.
 * A wrong answer drops the skill to attempted, and it climbs again with right ones. There is no time decay yet.
 * Plain functions with no browser or Astro imports, so every rule is unit tested (tests/unit/math-mastery.test.ts).
 */
import type { AdaptiveEvent, AdaptiveRecord } from '../scripts/adaptivestore';

/** The med math course id in the adaptive record (the same value as MATH_COURSE_ID in adaptive.ts; a test keeps them equal). */
export const MASTERY_COURSE = 'med-math';

export const MASTERY_LEVELS = ['not-started', 'attempted', 'familiar', 'proficient', 'mastered'] as const;
export type MasteryLevel = (typeof MASTERY_LEVELS)[number];

/** The words a student reads and a screen reader says. */
export const MASTERY_NAMES: Readonly<Record<MasteryLevel, string>> = Object.freeze({
  'not-started': 'Not started', attempted: 'Attempted', familiar: 'Familiar', proficient: 'Proficient', mastered: 'Mastered',
});

/** One line each, for the legend. */
export const MASTERY_MEANS: Readonly<Record<MasteryLevel, string>> = Object.freeze({
  'not-started': 'No answers yet',
  attempted: 'Latest answer was wrong',
  familiar: 'Latest answer was right',
  proficient: 'Last three answers right',
  mastered: 'Last three right, on three days',
});

/** Course mastery points per level: a skill counts once it is familiar, and is worth the most when mastered. */
export const MASTERY_POINTS: Readonly<Record<MasteryLevel, number>> = Object.freeze({
  'not-started': 0, attempted: 0, familiar: 1, proficient: 2, mastered: 3,
});
const MAX_POINTS = 3;

export type MasteryAnswer = Pick<AdaptiveEvent, 'correct' | 'day' | 'at' | 'item'>;

/** An answer dated further ahead than this (clock skew allowed) cannot have happened yet and counts for nothing. */
export const FUTURE_SLACK_MS = 5 * 60_000;

/** Each item's latest answer, oldest first. A tie in time goes to the wrong answer; future-dated answers are left out. */
export function latestPerItem(answers: readonly MasteryAnswer[], now: number = Date.now()): MasteryAnswer[] {
  const latest = new Map<string, MasteryAnswer>();
  for (const answer of answers) {
    if (answer.at > now + FUTURE_SLACK_MS) continue;
    const seen = latest.get(answer.item);
    if (!seen || answer.at > seen.at || (answer.at === seen.at && !answer.correct)) latest.set(answer.item, answer);
  }
  return [...latest.entries()].sort((a, b) => a[1].at - b[1].at || a[0].localeCompare(b[0])).map(([, answer]) => answer);
}

/** The level for a skill's answers (any order). */
export function skillLevel(answers: readonly MasteryAnswer[], now: number = Date.now()): MasteryLevel {
  const ordered = latestPerItem(answers, now);
  if (ordered.length === 0) return 'not-started';
  if (!ordered[ordered.length - 1]!.correct) return 'attempted';
  const lastThree = ordered.slice(-3);
  if (lastThree.length < 3 || !lastThree.every((answer) => answer.correct)) return 'familiar';
  return new Set(lastThree.map((answer) => answer.day)).size >= 3 ? 'mastered' : 'proficient';
}

/** A skill's saved answers: the med math events of this lesson and activity. */
export function skillAnswers(record: AdaptiveRecord, lesson: string, activity: string): AdaptiveEvent[] {
  return record.events.filter((event) => event.course === MASTERY_COURSE && event.lesson === lesson && event.activity === activity);
}

export interface MasteryUnit {
  id: string;
  /** The course-map lesson the unit's practice pages save answers under (PRACTICE_LESSON in adaptive.ts). */
  lesson: string;
  skills: readonly { activity: string }[];
}

export interface UnitMastery {
  id: string;
  levels: MasteryLevel[];
  /** When the skill was last answered, or 0. */
  latest: number[];
  /** Skills at proficient or mastered. */
  proficient: number;
}

export function unitMastery(unit: MasteryUnit, record: AdaptiveRecord, now: number = Date.now()): UnitMastery {
  const answers = unit.skills.map((skill) => latestPerItem(skillAnswers(record, unit.lesson, skill.activity), now));
  const levels = answers.map((list) => skillLevel(list, now));
  return {
    id: unit.id,
    levels,
    latest: answers.map((list) => list.reduce((most, event) => Math.max(most, event.at), 0)),
    proficient: levels.filter((level) => level === 'proficient' || level === 'mastered').length,
  };
}

export interface CourseMastery {
  units: UnitMastery[];
  skills: number;
  proficient: number;
  /** 0 to 100: mastery points earned over the points every skill could earn. */
  percent: number;
}

export function courseMastery(units: readonly MasteryUnit[], record: AdaptiveRecord, now: number = Date.now()): CourseMastery {
  const list = units.map((unit) => unitMastery(unit, record, now));
  const levels = list.flatMap((unit) => unit.levels);
  const points = levels.reduce((sum, level) => sum + MASTERY_POINTS[level], 0);
  return {
    units: list,
    skills: levels.length,
    proficient: list.reduce((sum, unit) => sum + unit.proficient, 0),
    percent: levels.length === 0 ? 0 : Math.round((100 * points) / (levels.length * MAX_POINTS)),
  };
}

export interface UpNext {
  unit: number;
  skill: number;
  /** "start" for a skill never answered, "continue" for one already begun. */
  mode: 'start' | 'continue';
}

/**
 * Where to go next, in this order:
 *  1. the begun skill below proficient that was answered most recently (pick up where you were),
 *  2. else the first skill, in course order, not started,
 *  3. else the first skill, in course order, below mastered,
 *  4. else nothing: every skill is mastered.
 */
export function upNext(course: CourseMastery): UpNext | null {
  let recent: UpNext | null = null;
  let recentAt = -1;
  let fresh: UpNext | null = null;
  let below: UpNext | null = null;
  for (let u = 0; u < course.units.length; u++) {
    const unit = course.units[u]!;
    for (let s = 0; s < unit.levels.length; s++) {
      const level = unit.levels[s]!;
      if ((level === 'attempted' || level === 'familiar') && unit.latest[s]! > recentAt) {
        recent = { unit: u, skill: s, mode: 'continue' };
        recentAt = unit.latest[s]!;
      }
      if (level === 'not-started' && !fresh) fresh = { unit: u, skill: s, mode: 'start' };
      if (level !== 'mastered' && !below) below = { unit: u, skill: s, mode: level === 'not-started' ? 'start' : 'continue' };
    }
  }
  return recent ?? fresh ?? below;
}
