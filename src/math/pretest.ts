/**
 * The med math pre-test (D-pending, Christian 2026-12-03; D-213, 2026-12-18): each module asks up to 20 questions drawn
 * across that module's skills. A module counts as complete and skippable only with 18 of 20 right (90%). A module with
 * fewer than 20 published items asks what it has, never pads or repeats, and shows no pass or skip until it has 20.
 * Below 18 the module stays open and the gaps feed practice. Plain functions with no browser or Astro imports, so
 * every rule is unit tested (tests/unit/math-pretest.test.ts).
 *
 * Nothing new is stored. Each answer is one event in the existing on-device adaptive record, marked by an activity name
 * with the "pretest-" prefix (src/math/pretest-mark.ts) and an item id with the same prefix, so it never counts toward
 * mastery and never mixes with the practice answers of the same question. A skipped question is saved as a wrong answer.
 *
 * Known or gap, per skill, from the newest pre-test answer to each of that skill's items:
 *   known       every item's newest pre-test answer is right, and no practice answer given after them is wrong.
 *   gap         an item's newest pre-test answer is wrong or was skipped, or a practice answer given after is wrong.
 *   not tested  the skill has no pre-test answer (it has no question to ask).
 * A module's score is its newest 20 distinct items' newest answers. "Skippable" never changes a mastery level (src/math/mastery.ts).
 */
import { practiceEvent, clockFor } from './adaptive';
import { FUTURE_SLACK_MS, latestPerItem, MASTERY_COURSE, skillAnswers, skillLevel, type MasteryAnswer, type UpNext } from './mastery';
import { isPretestActivity, PRETEST_PREFIX, pretestActivity } from './pretest-mark';
import { capEvents, saveAdaptive, type AdaptiveEvent, type AdaptiveRecord } from '../scripts/adaptivestore';
import type { KeyValueStorage } from '../scripts/storage';

export { isPretestActivity, pretestActivity, PRETEST_PREFIX } from './pretest-mark';

/** Questions asked in each module, and how many of them must be right for the module to count as complete and skippable (90%). */
export const PRETEST_PER_MODULE = 20;
export const PRETEST_PASS = 18;

export interface PretestSkill { activity: string; label: string; href: string }
export interface PretestUnit { id: string; number: string; name: string; lesson: string; skills: readonly PretestSkill[] }

/** One sampled question: which unit and skill it tests, and which existing practice item it uses. */
export interface PretestQuestion { unit: number; skill: number; module: string; activity: string; item: string }

/**
 * Which questions to ask. `itemsOf` maps a practice activity to the ids of the items it offers (an activity with no item
 * is left out, never invented). Each unit asks up to `perModule` questions, in course order, taking one item of each of
 * its skills in turn (each unit starting at a different skill so the kinds of question are mixed), then the next item of
 * each, and so on. A unit with fewer items than `perModule` asks all it has: nothing is repeated or padded. The same every time.
 */
export function samplePretest(units: readonly PretestUnit[], itemsOf: Readonly<Record<string, readonly string[] | undefined>>, perModule: number = PRETEST_PER_MODULE): PretestQuestion[] {
  const picked: PretestQuestion[] = [];
  units.forEach((unit, u) => {
    const skills = unit.skills.map((skill, index) => ({ index, activity: skill.activity, items: itemsOf[skill.activity] ?? [] })).filter((skill) => skill.items.length > 0);
    if (skills.length === 0) return;
    const turn = Array.from({ length: skills.length }, (_, i) => skills[(u + i) % skills.length]!);
    const seen = new Set<string>();
    const rounds = Math.max(...skills.map((skill) => skill.items.length));
    for (let round = 0; round < rounds && seen.size < perModule; round++) {
      for (const skill of turn) {
        const item = skill.items[round];
        if (!item || seen.has(item) || seen.size >= perModule) continue;
        seen.add(item);
        picked.push({ unit: u, skill: skill.index, module: unit.id, activity: skill.activity, item });
      }
    }
  });
  return picked;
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

/** The pre-test answers (as mastery answers: item without the prefix) of one lesson, and of one skill when `activity` is given. Future-dated ones are dropped by latestPerItem. */
function pretestAnswers(record: AdaptiveRecord, lesson: string, activity?: string): MasteryAnswer[] {
  const kind = activity === undefined ? undefined : pretestActivity(activity);
  return record.events
    .filter((event) => event.course === MASTERY_COURSE && event.lesson === lesson && isPretestActivity(event.activity) && (kind === undefined || event.activity === kind))
    .map((event) => ({ correct: event.correct, day: event.day, at: event.at, item: event.item }));
}

export function skillStatus(record: AdaptiveRecord, lesson: string, activity: string, now: number = Date.now()): PretestStatus {
  const tests = latestPerItem(pretestAnswers(record, lesson, activity), now);
  if (tests.length === 0) return 'not-tested';
  if (tests.some((test) => !test.correct)) return 'gap';
  const newest = tests[tests.length - 1]!;
  const later = skillAnswers(record, lesson, activity).filter((answer) => answer.at > newest.at && answer.at <= now + FUTURE_SLACK_MS).sort((a, b) => a.at - b.at);
  return later.length > 0 && !later[later.length - 1]!.correct ? 'gap' : 'known';
}

/** How a module did: its newest `perModule` distinct items, each with its newest pre-test answer. */
export interface ModuleScore {
  asked: number;
  right: number;
  /** True with a full set of questions. A module with fewer published items than that can never be complete, so it shows no pass or skip. */
  full: boolean;
  /** Complete and skippable: a full set with at least PRETEST_PASS right. */
  passed: boolean;
}

export function moduleScore(record: AdaptiveRecord, lesson: string, now: number = Date.now(), perModule: number = PRETEST_PER_MODULE, pass: number = PRETEST_PASS): ModuleScore {
  const answers = latestPerItem(pretestAnswers(record, lesson), now).slice(-perModule);
  const right = answers.filter((answer) => answer.correct).length;
  const full = answers.length >= perModule;
  return { asked: answers.length, right, full, passed: full && right >= pass };
}

export interface PretestUnitResult { unit: PretestUnit; score: ModuleScore; skills: { skill: PretestSkill; status: PretestStatus }[] }
export interface PretestResult {
  units: PretestUnitResult[];
  /** Modules that are complete and skippable. */
  passed: number;
  /** Skills with a gap, not counting the skills of a module that is complete. */
  gaps: number;
  /** Skills with no pre-test answer. */
  untested: number;
  /** Modules that were asked some questions but have fewer than a full set, so they show no pass or skip yet. */
  short: number;
  /** True when any skill has a pre-test answer. */
  taken: boolean;
}

export function pretestResult(units: readonly PretestUnit[], record: AdaptiveRecord, now: number = Date.now()): PretestResult {
  const list = units.map((unit) => ({
    unit,
    score: moduleScore(record, unit.lesson, now),
    skills: unit.skills.map((skill) => ({ skill, status: skillStatus(record, unit.lesson, skill.activity, now) })),
  }));
  const open = list.filter((entry) => !entry.score.passed).flatMap((entry) => entry.skills);
  return {
    units: list,
    passed: list.filter((entry) => entry.score.passed).length,
    gaps: open.filter((entry) => entry.status === 'gap').length,
    untested: list.flatMap((entry) => entry.skills).filter((entry) => entry.status === 'not-tested').length,
    short: list.filter((entry) => entry.score.asked > 0 && !entry.score.full).length,
    taken: list.some((entry) => entry.skills.some((skill) => skill.status !== 'not-tested')),
  };
}

/**
 * The first gap, in course order, the student has not yet brought to proficient by practicing. It is where "Up next"
 * points after a pre-test, and where "Start with my first gap" goes. A module that is complete and skippable has no gaps
 * to send the student to. Null with no pre-test, no gap, or every gap worked.
 */
export function nextGap(units: readonly PretestUnit[], record: AdaptiveRecord, now: number = Date.now()): UpNext | null {
  for (let u = 0; u < units.length; u++) {
    const unit = units[u]!;
    if (moduleScore(record, unit.lesson, now).passed) continue;
    for (let s = 0; s < unit.skills.length; s++) {
      const skill = unit.skills[s]!;
      if (skillStatus(record, unit.lesson, skill.activity, now) !== 'gap') continue;
      const level = skillLevel(skillAnswers(record, unit.lesson, skill.activity));
      if (level === 'proficient' || level === 'mastered') continue;
      return { unit: u, skill: s, mode: level === 'not-started' ? 'start' : 'continue' };
    }
  }
  return null;
}
