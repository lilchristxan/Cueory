/**
 * Med math on the on-device adaptive store (D-pending, Christian 2026-11-29). Plain functions: they turn an answered
 * practice question into a stored event, and stored events back into the course guide's "next for you".
 *
 * The practice pages are labeled samples keyed by sample module slugs, while the course map is MM1 to MM4 (lessons
 * MM1-L01 and so on, content/curriculum/blocks-v4.csv). PRACTICE_LESSON ties each sample page to the nearest map
 * lesson. These are structure tags only, no question or clinical content; edit the table when the real lessons land.
 */
import { courseGuide, type CourseGuide, type StartedLesson } from '../islands/adaptive-learning/course-guide';
import { dayNumber, type StudyClock } from '../islands/adaptive-learning/calendar';
import { emptyProgress, recordModuleAnswer, type ModuleShape } from '../islands/adaptive-learning/module-path';
import type { MapUnit } from '../islands/lessonmap';
import {
  recordAdaptiveEvent, type AdaptiveEvent, type AdaptiveLevel, type AdaptiveRecord, type AdaptiveTechnique,
} from '../scripts/adaptivestore';
import type { KeyValueStorage } from '../scripts/storage';
import { isPretestActivity } from './pretest-mark';

export const MATH_COURSE_ID = 'med-math';
export const MATH_HOME = '/learn/math';

/** Sample practice module slug to its course-map lesson. */
export const PRACTICE_LESSON: Readonly<Record<string, string>> = Object.freeze({
  'math-refresh': 'mm1-l02',
  'units-conversions': 'mm1-l01',
  'intake-output': 'mm1-l03',
  'orders-labels': 'mm1-l04',
  'oral-meds': 'mm2-l01',
  'injections-syringes': 'mm2-l02',
  'weight-based-dosing': 'mm2-l04',
  'iv-fluids-infusions': 'mm3-l01',
  'piggybacks-iv-push': 'mm3-l03',
  'critical-care-drips': 'mm4-l01',
});

/** How each practice mode is asked, and the thinking level it shows. The quiz shows understanding; working a dose shows application; the safe-or-not call shows analysis. */
export const ACTIVITY_TAGS: Readonly<Record<string, { level: AdaptiveLevel; technique: AdaptiveTechnique }>> = Object.freeze({
  quiz: { level: 'understand', technique: 'learning questions' },
  'step-builder': { level: 'apply', technique: 'fill in the blank' },
  'measure-it': { level: 'apply', technique: 'fill in the blank' },
  pump: { level: 'apply', technique: 'fill in the blank' },
  'is-this-safe': { level: 'analyze', technique: 'case questions' },
});

const SLUG_OF_LESSON: ReadonlyMap<string, string> = new Map(Object.entries(PRACTICE_LESSON).map(([slug, lesson]) => [lesson, slug]));

/** Lessons that have a practice page. Everything else on the map is coming soon. */
export const openMathLessons = (): ReadonlySet<string> => new Set(SLUG_OF_LESSON.keys());

/**
 * Where "next for you" opens a lesson. A lesson not started opens at the step builder. A started lesson opens the
 * activity that most needs another go, so finishing it answers the review the guide asked for: the activity of the
 * item most recently missed (its last answer wrong), else (with `items`, what the lesson offers) the first activity
 * not tried yet, else the activity practiced longest ago.
 */
export function lessonHref(lesson: string, record?: AdaptiveRecord, items?: Readonly<Record<string, readonly string[]>>): string | undefined {
  const slug = SLUG_OF_LESSON.get(lesson);
  if (!slug) return undefined;
  const latest = new Map<string, AdaptiveEvent>();
  for (const event of record?.events ?? []) {
    if (event.course !== MATH_COURSE_ID || event.lesson !== lesson || !event.activity || !ACTIVITY_TAGS[event.activity]) continue;
    const key = `${event.activity}|${event.item}`;
    const seen = latest.get(key);
    if (!seen || event.at >= seen.at) latest.set(key, event);
  }
  const last = [...latest.values()];
  const missed = last.filter((event) => !event.correct).sort((a, b) => b.at - a.at)[0];
  const stalest = [...last].sort((a, b) => a.at - b.at)[0];
  const untried = items?.[lesson]?.find((key) => !latest.has(key))?.split('|')[0];
  const activity = missed?.activity ?? untried ?? stalest?.activity ?? 'step-builder';
  return `${MATH_HOME}/${slug}/practice/${activity}`;
}

export const clockFor = (now: Date): StudyClock => {
  const pad = (n: number) => String(n).padStart(2, '0');
  return { now: now.getTime(), day: `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}` };
};

/** The event for one answered practice question, or undefined for a page with no map lesson or an unknown mode. */
export function practiceEvent(
  slug: string, activity: string, item: string, correct: boolean, clock: StudyClock, options?: number,
): AdaptiveEvent | undefined {
  const lesson = PRACTICE_LESSON[slug];
  const tags = ACTIVITY_TAGS[activity];
  if (!lesson || !tags) return undefined;
  return {
    course: MATH_COURSE_ID, module: lesson.split('-')[0]!, lesson, concept: lesson, level: tags.level, item, activity,
    correct, day: clock.day, at: clock.now, technique: tags.technique, ...(options ? { options } : {}),
  };
}

/** Saves one answered practice question. False when it could not be kept (blocked storage, unknown page). */
export function recordPractice(
  storage: KeyValueStorage | undefined, slug: string, activity: string, item: string, correct: boolean,
  options?: number, now: Date = new Date(),
): boolean {
  const event = practiceEvent(slug, activity, item, correct, clockFor(now), options);
  return event ? recordAdaptiveEvent(storage, event) !== null : false;
}

/** One concept per lesson, and no separate diagnostic: the practice boards are the whole of the study. */
const shapeOf = (lesson: string): ModuleShape => ({ concepts: [lesson], practiceTechniques: [] });

/** Every lesson with stored answers, rebuilt through the engine in the order the answers were given. */
export function startedLessons(record: AdaptiveRecord): Map<string, StartedLesson> {
  const started = new Map<string, StartedLesson>();
  // A pre-test answer (src/math/pretest.ts) is a check of what the student already knows, not practice, so the engine skips it.
  const events = record.events.filter((event) => event.course === MATH_COURSE_ID && !isPretestActivity(event.activity)).sort((a, b) => a.at - b.at);
  for (const event of events) {
    try {
      dayNumber(event.day);
      const lesson = started.get(event.lesson) ?? {
        shape: shapeOf(event.lesson),
        progress: { ...emptyProgress(), watched: true, read: true, diagnosed: true },
      };
      started.set(event.lesson, {
        shape: lesson.shape,
        progress: recordModuleAnswer(lesson.progress, event.concept, event.level, event.correct, {
          itemId: event.item, clock: { now: event.at, day: event.day },
          ...(event.technique ? { technique: event.technique } : {}),
          ...(event.options ? { options: event.options } : {}),
        }),
      });
    } catch {
      // An event the engine cannot place is skipped, never guessed.
    }
  }
  return started;
}

/**
 * True when the student's latest answer to every item the lesson offers is right. The sample lessons have too few
 * items for the engine to reach mastery, so such a lesson is "used up": not mastered, just nothing new left in it.
 */
export function lessonUsedUp(lesson: string, record: AdaptiveRecord, items: Readonly<Record<string, readonly string[]>>): boolean {
  const offered = items[lesson];
  if (!offered?.length) return false;
  const latest = new Map<string, AdaptiveEvent>();
  for (const event of record.events) {
    if (event.course !== MATH_COURSE_ID || event.lesson !== lesson || !event.activity) continue;
    const key = `${event.activity}|${event.item}`;
    const seen = latest.get(key);
    if (!seen || event.at >= seen.at) latest.set(key, event);
  }
  return offered.every((key) => latest.get(key)?.correct === true);
}

/**
 * The course guide for med math from what is stored. With `unitId`, only that unit is guided. With `items` (what each
 * lesson offers), a used-up lesson is not suggested again to keep going: the guide moves to another lesson. A review
 * that falls due is still suggested, and nothing is marked mastered.
 */
export function mathGuide(
  units: readonly MapUnit[], record: AdaptiveRecord, today: StudyClock, unitId?: string,
  items?: Readonly<Record<string, readonly string[]>>,
): CourseGuide {
  const scoped = unitId ? units.filter((unit) => unit.id === unitId) : units;
  const open = new Set(openMathLessons());
  const started = startedLessons(record);
  let guide = courseGuide(scoped, open, started, today);
  for (let guard = 0; guard < 64 && items; guard++) {
    const pick = guide.recommended;
    if (!pick || pick.kind === 'review' || !lessonUsedUp(pick.lesson, record, items)) break;
    open.delete(pick.lesson);
    started.delete(pick.lesson);
    guide = courseGuide(scoped, open, started, today);
  }
  return guide;
}
