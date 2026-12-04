/**
 * Unit mastery for the Med-Surg units list (Christian, 1 Dec 2026). Pure functions, unit tested
 * (tests/unit/unitmastery.test.ts). Reads only the on-device adaptive record (src/scripts/adaptivestore.ts).
 *
 * How the percentage is computed
 * ------------------------------
 * The adaptive engine (src/islands/adaptive-learning/module-path.ts) sorts every answered practice question into one
 * of five thinking levels: remember, understand, apply, analyze, evaluate. For each level it judges the evidence and
 * gives a status: not started, gap, developing, sufficient or strong. A level counts as "shown" (mastered) when its
 * status is "sufficient" or "strong" (isShown). A level fades back one status when its cards are overdue for review.
 *
 * 1. A lesson is judged as one concept, the way med math does it (src/math/adaptive.ts): every stored answer for the
 *    lesson (course "med-surg", lesson id in lowercase) is replayed through the engine oldest first.
 * 2. A lesson's score is the share of the three practice levels (remember, understand, apply: READY_LEVELS) that are
 *    shown: 0, 1/3, 2/3 or 1. The deeper analyze and evaluate levels are not part of the unit bar.
 * 3. The unit's mastery is the average of its lessons' scores over ALL the unit's lessons, including lessons with no
 *    answers yet (they score 0), rounded down to a whole percent.
 *
 * So 100% means every lesson in the unit has shown remember, understand and apply. No score is predicted and nothing
 * is sent anywhere. Until the Med-Surg practice pages save answers under course "med-surg", every bar reads 0%.
 */
import type { StudyClock } from '../islands/adaptive-learning/calendar';
import { dayNumber } from '../islands/adaptive-learning/calendar';
import {
  emptyProgress, isShown, levelStatus, READY_LEVELS, recordModuleAnswer, type ModuleProgress,
} from '../islands/adaptive-learning/module-path';
import type { AdaptiveRecord } from './adaptivestore';

export const MEDSURG_COURSE_ID = 'med-surg';

/** One lesson's score from 0 to 1: the share of remember, understand and apply that are shown. */
export function lessonMastery(lessonId: string, record: AdaptiveRecord, today: StudyClock, course: string = MEDSURG_COURSE_ID): number {
  const lesson = lessonId.toLowerCase();
  const events = record.events
    .filter((event) => event.course === course && event.lesson === lesson)
    .sort((a, b) => a.at - b.at);
  let progress: ModuleProgress = { ...emptyProgress(), watched: true, read: true, diagnosed: true };
  for (const event of events) {
    try {
      dayNumber(event.day);
      progress = recordModuleAnswer(progress, lesson, event.level, event.correct, {
        itemId: event.item,
        // A pre-test answer is diagnostic evidence at the engine's diagnostic weight (level-pretest.ts).
        ...(event.activity === 'pretest' ? { source: 'diagnostic' as const } : {}), clock: { now: event.at, day: event.day },
        ...(event.technique ? { technique: event.technique } : {}),
        ...(event.options ? { options: event.options } : {}),
      });
    } catch {
      // An event the engine cannot place is skipped, never guessed.
    }
  }
  const levels = progress.concepts.get(lesson);
  const shown = READY_LEVELS.filter((level) => isShown(levelStatus(levels?.[level], today))).length;
  return shown / READY_LEVELS.length;
}

/** A unit's mastery as a whole percent, 0 to 100 (see the top of this file). An empty unit is 0. */
export function unitMasteryPercent(lessonIds: readonly string[], record: AdaptiveRecord, today: StudyClock, course: string = MEDSURG_COURSE_ID): number {
  if (lessonIds.length === 0) return 0;
  let total = 0;
  for (const id of lessonIds) total += lessonMastery(id, record, today, course);
  return Math.min(100, Math.max(0, Math.floor((total / lessonIds.length) * 100 + 1e-9)));
}

/** The bar's accessible name, such as "Mastery of Body basics and nursing language: 0%". */
export const masteryLabel = (title: string, percent: number): string => `Mastery of ${title}: ${percent}%`;

/** Sentence case for this list only (D-47 keeps the rest of the site lowercase): capital first letter, nothing else changed. */
export const sentenceCase = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

/** The study clock for a moment, using the device's local calendar day (the same day rule the practice pages save). */
export function localClock(now: Date): StudyClock {
  const pad = (n: number) => String(n).padStart(2, '0');
  return { now: now.getTime(), day: `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}` };
}
