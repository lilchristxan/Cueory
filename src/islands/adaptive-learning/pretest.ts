/**
 * Unit pre-test: pure rules, no storage and no network (tests/unit/pretest.test.ts).
 *
 * A pre-test draws a few published questions from each lesson of one unit. Each lesson then gets one of three results:
 *   mastered    at least MASTERY_MIN_ASKED of its questions were asked and every one was answered right;
 *   gap         it was tested and at least one answer was wrong;
 *   not-tested  fewer than MASTERY_MIN_ASKED questions were asked (too little evidence), so it is never "mastered".
 * Defaults (D-pending, Christian can change them): 2 questions per lesson, 20 questions at most, mastery = all right.
 * The result is saved as counts per lesson in the on-device adaptive record (src/scripts/adaptivestore.ts, PretestRow).
 * Right and wrong come only from the check_answer function; nothing here sees an answer key.
 */
import type { AdaptiveRecord, PretestRow } from '../../scripts/adaptivestore';
import { DEFAULT_ENGINE_SETTINGS, resolveScopedParams, type EngineSettingsInput } from './engine-settings';

export const PRETEST_PER_LESSON = DEFAULT_ENGINE_SETTINGS.lessonPretest.perLesson;
export const PRETEST_MAX_QUESTIONS = DEFAULT_ENGINE_SETTINGS.lessonPretest.maxQuestions;
/** A lesson needs at least this many questions asked before "all right" counts as mastery. */
export const MASTERY_MIN_ASKED = DEFAULT_ENGINE_SETTINGS.lessonPretest.minAskedForMastery;

export type PretestStatus = 'mastered' | 'gap' | 'not-tested';

/** One lesson's published questions (ids only), in the order the lessons appear in the unit. */
export interface LessonPool { lesson: string; questionIds: readonly string[] }
export interface LessonDraw { lesson: string; questionIds: string[] }
export interface LessonResult { lesson: string; asked: number; right: number; status: PretestStatus }

export function pretestStatus(
  asked: number,
  right: number,
  settings?: EngineSettingsInput,
): PretestStatus {
  const minAsked = resolveScopedParams(settings).lessonPretest.minAskedForMastery;
  if (!Number.isInteger(asked) || !Number.isInteger(right) || asked < minAsked || right < 0 || right > asked) {
    return 'not-tested';
  }
  return right === asked ? 'mastered' : 'gap';
}

/** A fair shuffle (Fisher-Yates) that never changes its input. `random` returns a number from 0 up to, not including, 1. */
function shuffled<T>(items: readonly T[], random: () => number): T[] {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i--) {
    const draw = random();
    const j = Math.floor((Number.isFinite(draw) ? Math.min(1 - Number.EPSILON, Math.max(0, draw)) : 0) * (i + 1));
    [result[i], result[j]] = [result[j]!, result[i]!];
  }
  return result;
}

/**
 * The questions to ask: `perLesson` from each lesson, picked at random, lessons in unit order. A lesson with fewer than
 * MASTERY_MIN_ASKED questions is skipped (asking it could never show mastery). When the unit has more lessons than
 * `cap` allows, the first lessons that fit are asked, so every lesson asked gets its full set.
 */
export function selectPretest(
  pools: readonly LessonPool[],
  random: () => number = Math.random,
  perLesson?: number,
  cap?: number,
  settings?: EngineSettingsInput,
): LessonDraw[] {
  const lp = resolveScopedParams(settings).lessonPretest;
  const take = Math.max(lp.minAskedForMastery, Math.floor(perLesson ?? lp.perLesson));
  const maxCap = cap ?? lp.maxQuestions;
  const draws: LessonDraw[] = [];
  let total = 0;
  const seen = new Set<string>();
  for (const pool of pools) {
    if (seen.has(pool.lesson)) continue;
    seen.add(pool.lesson);
    const ids = [...new Set(pool.questionIds)];
    if (ids.length < lp.minAskedForMastery) continue;
    const count = Math.min(take, ids.length);
    if (total + count > maxCap) continue;
    draws.push({ lesson: pool.lesson, questionIds: shuffled(ids, random).slice(0, count) });
    total += count;
  }
  return draws;
}

/**
 * One result for every lesson of the unit, in unit order. `rightIds` holds the ids of the questions answered right;
 * lessons that were not drawn are not-tested.
 */
export function scorePretest(
  lessonIds: readonly string[],
  draws: readonly LessonDraw[],
  rightIds: ReadonlySet<string>,
  settings?: EngineSettingsInput,
): LessonResult[] {
  const drawn = new Map(draws.map(draw => [draw.lesson, draw.questionIds]));
  return lessonIds.map(lesson => {
    const ids = drawn.get(lesson) ?? [];
    const right = ids.filter(id => rightIds.has(id)).length;
    return { lesson, asked: ids.length, right, status: pretestStatus(ids.length, right, settings) };
  });
}

/** The two lists on the results screen, each in unit order. Not-tested lessons start with the gaps: nothing shows they are known. */
export function splitResults(results: readonly LessonResult[]): { skip: LessonResult[]; start: LessonResult[] } {
  return {
    skip: results.filter(result => result.status === 'mastered'),
    start: results.filter(result => result.status !== 'mastered'),
  };
}

/** The record with this unit's lessons replaced by the new result. Lessons that were not asked keep no row. */
export function applyPretest(
  record: AdaptiveRecord,
  unitLessonIds: readonly string[],
  results: readonly LessonResult[],
  day: string,
): AdaptiveRecord {
  const inUnit = new Set(unitLessonIds);
  const kept = (record.pretests ?? []).filter(row => !inUnit.has(row.lesson));
  const added: PretestRow[] = results
    .filter(result => inUnit.has(result.lesson) && result.asked > 0)
    .map(({ lesson, asked, right }) => ({ lesson, asked, right, day }));
  const pretests = [...kept, ...added];
  const { pretests: _old, ...rest } = record;
  return pretests.length ? { ...rest, pretests } : rest;
}

/** What the saved result says about each lesson of a unit (lessons with no row are absent). */
export function savedStatuses(
  record: AdaptiveRecord,
  lessonIds: readonly string[],
  settings?: EngineSettingsInput,
): Map<string, PretestStatus> {
  const wanted = new Set(lessonIds);
  const statuses = new Map<string, PretestStatus>();
  for (const row of record.pretests ?? []) {
    if (wanted.has(row.lesson)) statuses.set(row.lesson, pretestStatus(row.asked, row.right, settings));
  }
  return statuses;
}

/** The first lesson, in unit order, whose saved result is a gap. */
export function firstGapLesson(lessonIds: readonly string[], statuses: ReadonlyMap<string, PretestStatus>): string | undefined {
  return lessonIds.find(lesson => statuses.get(lesson) === 'gap');
}
