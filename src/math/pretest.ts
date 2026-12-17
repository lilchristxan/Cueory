/**
 * The med math pre-test (D-pending, Christian 2026-12-03): a short check, one question per skill it samples, that shows
 * which skills a student already knows and where the gaps are. Plain functions with no browser or Astro imports, so
 * every rule is unit tested (tests/unit/math-pretest.test.ts).
 *
 * Nothing new is stored. Each answer is one event in the existing on-device adaptive record, marked by an activity name
 * with the "pretest-" prefix (src/math/pretest-mark.ts) and an item id with the same prefix, so it never counts toward
 * mastery and never mixes with the practice answers of the same question. A skipped question is saved as a wrong answer.
 *
 * Known or gap, per skill, from the newest pre-test answer to that skill:
 *   known       the newest pre-test answer is right, and no practice answer given after it is wrong.
 *   gap         the newest pre-test answer is wrong or was skipped, or a practice answer given after a right one is wrong.
 *   not tested  the skill has no pre-test answer (it has no question to ask, or this run did not sample it).
 * "Known" only means "you can skip it": it never changes a mastery level (src/math/mastery.ts).
 */
import { practiceEvent, clockFor } from './adaptive';
import { FUTURE_SLACK_MS, MASTERY_COURSE, skillAnswers, skillLevel, type UpNext } from './mastery';
import { isPretestActivity, PRETEST_PREFIX, pretestActivity } from './pretest-mark';
import { capEvents, saveAdaptive, type AdaptiveEvent, type AdaptiveRecord } from '../scripts/adaptivestore';
import type { KeyValueStorage } from '../scripts/storage';

export { isPretestActivity, pretestActivity, PRETEST_PREFIX } from './pretest-mark';

/** The most questions one pre-test asks. With more skills than this, each unit still gets at least one question. */
export const PRETEST_MAX = 12;

export interface PretestSkill { activity: string; label: string; href: string }
export interface PretestUnit { id: string; number: string; name: string; lesson: string; skills: readonly PretestSkill[] }

/** One sampled question: which unit and skill it tests, and which existing practice item it uses. */
export interface PretestQuestion { unit: number; skill: number; module: string; activity: string; item: string }

/**
 * Which skills to test. `itemOf` maps a practice activity to the id of the item it offers (an activity with no item is
 * left out, never invented). Every unit that has a testable skill gets one question first (in course order, each unit
 * starting at a different skill so the kinds of question are mixed), then a second round adds the next skill of each
 * unit, and so on until `max` questions. The result is in course order, and the same every time.
 */
export function samplePretest(units: readonly PretestUnit[], itemOf: Readonly<Record<string, string | undefined>>, max: number = PRETEST_MAX): PretestQuestion[] {
  const testable = units.map((unit) => unit.skills.map((skill, index) => (itemOf[skill.activity] ? index : -1)).filter((index) => index >= 0));
  const picked: PretestQuestion[] = [];
  const rounds = Math.max(0, ...testable.map((list) => list.length));
  for (let round = 0; round < rounds && picked.length < max; round++) {
    for (let u = 0; u < units.length && picked.length < max; u++) {
      const list = testable[u]!;
      if (round >= list.length) continue;
      const skill = list[(u + round) % list.length]!;
      const activity = units[u]!.skills[skill]!.activity;
      picked.push({ unit: u, skill, module: units[u]!.id, activity, item: itemOf[activity]! });
    }
  }
  return picked.sort((a, b) => a.unit - b.unit || a.skill - b.skill);
}

export interface PretestAnswer { question: PretestQuestion; correct: boolean; options?: number }

/** The events to save for a finished pre-test, in the order the questions were asked. Answers the store cannot place are left out. */
export function pretestEvents(answers: readonly PretestAnswer[], now: Date = new Date()): AdaptiveEvent[] {
  const clock = clockFor(now);
  const events: AdaptiveEvent[] = [];
  answers.forEach((answer, index) => {
    const item = pretestActivity(answer.question.item);
    if (item.length > 64) return;
    const event = practiceEvent(answer.question.module, answer.question.activity, item, answer.correct, { ...clock, now: clock.now + index }, answer.options);
    if (event) events.push({ ...event, activity: pretestActivity(answer.question.activity) });
  });
  return events;
}

/** Adds a finished pre-test to what is saved. Returns the record to show either way; `saved` is false when the browser would not keep it. */
export function savePretest(storage: KeyValueStorage | undefined, record: AdaptiveRecord, events: readonly AdaptiveEvent[]): { record: AdaptiveRecord; saved: boolean } {
  const next: AdaptiveRecord = { version: record.version, events: capEvents([...record.events, ...events]) };
  return { record: next, saved: saveAdaptive(storage, next) };
}

export type PretestStatus = 'known' | 'gap' | 'not-tested';

/** The practice activities whose board already has its own "Don't know?" button, so the pre-test adds no second skip. */
export const OWN_DONT_KNOW: readonly string[] = Object.freeze(['quiz']);

/** A shared sample item (its id starts "sample-"), as opposed to a real item written for one unit. */
export const isSampleItem = (item: string): boolean => item.startsWith('sample-');

/** The small line above a question: a shared sample item names no unit (it is not that unit's question), a real item does. */
export const pretestKicker = (item: string, unitName: string): string => (isSampleItem(item) ? 'Pre-test · Sample question' : `Pre-test · ${unitName}`);

/** True when any pre-test answer on this device was to a sample item, so the results are a preview. */
export function usedSampleItems(record: AdaptiveRecord): boolean {
  return record.events.some((event) => event.course === MASTERY_COURSE && isPretestActivity(event.activity) && isSampleItem(event.item.slice(PRETEST_PREFIX.length)));
}

/** The newest pre-test answer to one skill, or undefined. Answers dated in the future (a wrong clock) are ignored, as mastery does. */
function newestPretest(record: AdaptiveRecord, lesson: string, activity: string, now: number): AdaptiveEvent | undefined {
  const kind = pretestActivity(activity);
  let newest: AdaptiveEvent | undefined;
  for (const event of record.events) {
    if (event.course !== MASTERY_COURSE || event.lesson !== lesson || event.activity !== kind || event.at > now + FUTURE_SLACK_MS) continue;
    if (!newest || event.at >= newest.at) newest = event;
  }
  return newest;
}

export function skillStatus(record: AdaptiveRecord, lesson: string, activity: string, now: number = Date.now()): PretestStatus {
  const test = newestPretest(record, lesson, activity, now);
  if (!test) return 'not-tested';
  if (!test.correct) return 'gap';
  const later = skillAnswers(record, lesson, activity).filter((answer) => answer.at > test.at && answer.at <= now + FUTURE_SLACK_MS).sort((a, b) => a.at - b.at);
  return later.length > 0 && !later[later.length - 1]!.correct ? 'gap' : 'known';
}

export interface PretestUnitResult { unit: PretestUnit; skills: { skill: PretestSkill; status: PretestStatus }[] }
export interface PretestResult {
  units: PretestUnitResult[];
  known: number;
  gaps: number;
  /** True when any skill has a pre-test answer. */
  taken: boolean;
}

export function pretestResult(units: readonly PretestUnit[], record: AdaptiveRecord): PretestResult {
  const list = units.map((unit) => ({ unit, skills: unit.skills.map((skill) => ({ skill, status: skillStatus(record, unit.lesson, skill.activity) })) }));
  const all = list.flatMap((entry) => entry.skills);
  return {
    units: list,
    known: all.filter((entry) => entry.status === 'known').length,
    gaps: all.filter((entry) => entry.status === 'gap').length,
    taken: all.some((entry) => entry.status !== 'not-tested'),
  };
}

/**
 * The first gap, in course order, the student has not yet brought to proficient by practicing. It is where "Up next"
 * points after a pre-test, and where "Start with my first gap" goes. Null with no pre-test, no gap, or every gap worked.
 */
export function nextGap(units: readonly PretestUnit[], record: AdaptiveRecord): UpNext | null {
  for (let u = 0; u < units.length; u++) {
    const unit = units[u]!;
    for (let s = 0; s < unit.skills.length; s++) {
      const skill = unit.skills[s]!;
      if (skillStatus(record, unit.lesson, skill.activity) !== 'gap') continue;
      const level = skillLevel(skillAnswers(record, unit.lesson, skill.activity));
      if (level === 'proficient' || level === 'mastered') continue;
      return { unit: u, skill: s, mode: level === 'not-started' ? 'start' : 'continue' };
    }
  }
  return null;
}
