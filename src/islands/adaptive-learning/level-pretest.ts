/**
 * The unit pre-test (Christian, 3 Dec 2026): a short check of what a student already knows in a unit, so they can skip
 * what they have down and spend their time on gaps. Pure functions, unit tested (tests/unit/pretest.test.ts). No
 * browser, storage or clock access: the caller passes the item pool, a seed and a StudyClock.
 *
 * It reuses the adaptive engine and adds no second scale:
 * - Questions come from the items the practice system already serves (an answer-free list: id, topic, lesson, thinking
 *   level, option count). Nothing here writes or holds question text, answers or rationales.
 * - Each answer is saved as an ordinary adaptive event (src/scripts/adaptivestore.ts, activity "pretest"), and the engine
 *   replays it at the diagnostic's weight (SOURCE_WEIGHT.diagnostic, module-path.ts). A pre-test alone cannot make a
 *   level "sufficient": the engine asks for about six right answers at a level, and the design says a diagnostic "sets a
 *   starting status" only (docs/design/module-mastery-path.md, "The diagnostic and calibration"). So a pre-test moves a
 *   level from "not started" to "developing" or "gap", counts as the first of those answers, and never moves the unit bar
 *   on its own. The bar moves as spaced practice confirms it.
 * - "Already solid" (the suggestion to skip) needs PER_LEVEL questions answered at every gate level with at most
 *   MAX_MISSES miss across the topic, so one slip or weak item does not fail an expert while lucky guesses stay rare.
 */
import { dayNumber, type StudyClock } from './calendar';
import {
  DEFAULT_ENGINE_SETTINGS,
  hasScopedOverride,
  resolveScopedParams,
  type EngineSettingsInput,
} from './engine-settings';
import { GATE_LEVELS, type ThinkingLevel } from './module-path';
import type { AdaptiveEvent } from '../../scripts/adaptivestore';

/** The levels a pre-test asks at: the engine's own gate for "ready" (understand and apply). Remember gets transferred credit. */
export const PRETEST_LEVELS: readonly ThinkingLevel[] = GATE_LEVELS;
/** Questions per topic at each level. Four per level (8 per topic) lets one miss be tolerated without letting guessers pass. */
export const PER_LEVEL = DEFAULT_ENGINE_SETTINGS.pretest.itemsPerLevel;
/** Total misses allowed across a topic's pre-test questions while still calling it "solid". */
export const MAX_MISSES = DEFAULT_ENGINE_SETTINGS.pretest.maxMisses;
/** A pre-test needs at least this many topics with enough questions; fewer is not worth calling a diagnosis. */
export const MIN_TOPICS = DEFAULT_ENGINE_SETTINGS.pretest.minTopics;
/** At most this many topics in one sitting (up to 48 questions). Topics left out come first next time. */
export const MAX_TOPICS = DEFAULT_ENGINE_SETTINGS.pretest.maxTopics;
/** The activity name saved on each event, so a pre-test answer can be told from practice. */
export const PRETEST_ACTIVITY = 'pretest';

/** One question the pre-test can ask. No question text or answer: only where it belongs and how it is asked. */
export interface PretestItem {
  id: string;
  topic: string;
  /** The lesson the item belongs to (a lowercase id such as "m00-l02"). */
  lesson: string;
  level: ThinkingLevel;
  /** How many answer options it shows (2 to 8); fewer options make a right answer count less. */
  options: number;
}

export interface PretestTopic {
  id: string;
  title: string;
  /** Where "start with this topic" goes: the topic's first open lesson. */
  href: string;
}

export interface PretestPlan {
  seed: string;
  /** The questions in the order they are asked. */
  questions: readonly PretestItem[];
  /** The topics being tested, in unit order. */
  tested: readonly string[];
  /** Topics with too few questions, or left out of this sitting. */
  untested: readonly string[];
}

export interface Availability {
  available: boolean;
  /** Topics with enough questions at every pre-test level. */
  testable: readonly string[];
  /** Questions a sitting would ask (never more than MAX_TOPICS x PER_LEVEL x levels). */
  questions: number;
}

const levelCounts = (items: readonly PretestItem[]): Map<ThinkingLevel, number> => {
  const counts = new Map<ThinkingLevel, number>();
  for (const item of items) counts.set(item.level, (counts.get(item.level) ?? 0) + 1);
  return counts;
};

/** The distinct items the pre-test may use: right level, unique id. Anything else in the pool is ignored. */
export function usableItems(items: readonly PretestItem[]): PretestItem[] {
  const seen = new Set<string>();
  const usable: PretestItem[] = [];
  for (const item of items) {
    if (!PRETEST_LEVELS.includes(item.level) || seen.has(item.id)) continue;
    seen.add(item.id);
    usable.push(item);
  }
  return usable;
}

/** A topic id is one topic, even when a manifest repeats its definition. Keep the first unit position. */
function uniqueTopics(topics: readonly PretestTopic[]): PretestTopic[] {
  const seen = new Set<string>();
  return topics.filter((topic) => {
    if (seen.has(topic.id)) return false;
    seen.add(topic.id);
    return true;
  });
}

/** Distinct topics (in unit order) with at least PER_LEVEL questions at every pre-test level. */
export function testableTopics(
  topics: readonly PretestTopic[],
  items: readonly PretestItem[],
  settings?: EngineSettingsInput,
): string[] {
  const usable = usableItems(items);
  return uniqueTopics(topics).filter((topic) => {
    const counts = levelCounts(usable.filter((item) => item.topic === topic.id));
    return PRETEST_LEVELS.every(
      (level) => (counts.get(level) ?? 0) >= resolveScopedParams(settings, level).pretest.itemsPerLevel,
    );
  }).map((topic) => topic.id);
}

/** Whether a pre-test can honestly be offered for this unit now, and how big it would be. */
export function availability(
  topics: readonly PretestTopic[],
  items: readonly PretestItem[],
  settings?: EngineSettingsInput,
): Availability {
  const pretestSettings = resolveScopedParams(settings).pretest;
  const testable = testableTopics(topics, items, settings);
  const available = testable.length >= pretestSettings.minTopics;
  const perTopic = PRETEST_LEVELS.reduce(
    (sum, level) => sum + resolveScopedParams(settings, level).pretest.itemsPerLevel,
    0,
  );
  const questions = available ? Math.min(testable.length, Math.max(0, pretestSettings.maxTopics)) * perTopic : 0;
  return { available, testable, questions };
}

/** A small seeded random source (mulberry32), so the same seed always makes the same pre-test. */
export function seededRandom(seed: string): () => number {
  let state = 2166136261;
  for (const char of seed) state = Math.imul(state ^ char.charCodeAt(0), 16777619) >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffled<T>(list: readonly T[], random: () => number): T[] {
  const copy = [...list];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [copy[i], copy[j]] = [copy[j]!, copy[i]!];
  }
  return copy;
}

/** What the student has already answered: item ids (any activity) and, per topic, how many pre-test answers exist. */
export interface History {
  answeredItems: ReadonlySet<string>;
  pretestAnswers: ReadonlyMap<string, number>;
}
export const noHistory: History = { answeredItems: new Set(), pretestAnswers: new Map() };

/**
 * One sitting. Topics that have not been pre-tested come first (so a retake covers what the last sitting left out), then
 * unit order; at most MAX_TOPICS. Per topic and level it takes PER_LEVEL questions, unseen ones before answered ones
 * (an answered item adds no new evidence when repeated), spread across the topic's lessons where it can. The questions
 * are then mixed, so the topic is not obvious from the order. Same pool, history and seed give the same plan.
 */
export function buildPlan(
  topics: readonly PretestTopic[],
  items: readonly PretestItem[],
  seed: string,
  history: History = noHistory,
  settings?: EngineSettingsInput,
): PretestPlan {
  const maxTopics = Math.max(0, resolveScopedParams(settings).pretest.maxTopics);
  const random = seededRandom(seed);
  const usable = usableItems(items);
  const testable = testableTopics(topics, usable, settings);
  const order = testable
    .map((id, index) => ({ id, index, done: history.pretestAnswers.get(id) ?? 0 }))
    .sort((a, b) => a.done - b.done || a.index - b.index)
    .slice(0, maxTopics)
    .sort((a, b) => a.index - b.index)
    .map((entry) => entry.id);
  const picked: PretestItem[] = [];
  for (const topic of order) {
    for (const level of PRETEST_LEVELS) {
      const perLevel = resolveScopedParams(settings, level).pretest.itemsPerLevel;
      const pool = shuffled(usable.filter((item) => item.topic === topic && item.level === level), random)
        .sort((a, b) => Number(history.answeredItems.has(a.id)) - Number(history.answeredItems.has(b.id)));
      const lessonsUsed = new Set<string>();
      for (let n = 0; n < perLevel; n++) {
        const unseenLeft = pool.some((item) => !history.answeredItems.has(item.id));
        const best = pool.find((item) => !lessonsUsed.has(item.lesson) && history.answeredItems.has(item.id) === !unseenLeft) ?? pool[0]!;
        pool.splice(pool.indexOf(best), 1);
        lessonsUsed.add(best.lesson);
        picked.push(best);
      }
    }
  }
  const tested = new Set(order);
  return {
    seed,
    questions: shuffled(picked, random),
    tested: order,
    untested: uniqueTopics(topics).map((topic) => topic.id).filter((id) => !tested.has(id)),
  };
}

export type Verdict = 'solid' | 'learn' | 'untested';

export interface LevelResult { level: ThinkingLevel; asked: number; right: number }
export interface TopicResult {
  topic: string;
  verdict: Verdict;
  levels: readonly LevelResult[];
}

/**
 * A topic is "solid" when it had PER_LEVEL or more questions at each pre-test level and at most MAX_MISSES miss in total.
 * Anything else it was asked is "learn". A topic with no questions is "untested" (too few questions, or left out this time).
 */
export function topicVerdict(levels: readonly LevelResult[], settings?: EngineSettingsInput): Verdict {
  const asked = levels.reduce((sum, level) => sum + level.asked, 0);
  if (asked === 0) return 'untested';
  const complete = PRETEST_LEVELS.every((level) => {
    const need = resolveScopedParams(settings, level).pretest.itemsPerLevel;
    return (levels.find((result) => result.level === level)?.asked ?? 0) >= need;
  });
  if (!complete) return 'learn';
  const topMaxMisses = resolveScopedParams(settings).pretest.maxMisses;
  const hasLevelMaxMisses = PRETEST_LEVELS.some((level) =>
    hasScopedOverride(settings, 'byLevel', level, 'pretest', 'maxMisses'),
  );
  if (hasLevelMaxMisses) {
    const perLevelOk = levels.every((level) => {
      const limit = resolveScopedParams(settings, level.level).pretest.maxMisses;
      return level.asked - level.right <= limit;
    });
    if (!perLevelOk) return 'learn';
    if (settings?.pretest?.maxMisses === undefined) return 'solid';
  }
  const misses = levels.reduce((sum, level) => sum + (level.asked - level.right), 0);
  return misses <= topMaxMisses ? 'solid' : 'learn';
}

/** Right or wrong per item id, for the questions of a plan. An unanswered question is not counted as asked. */
export function scorePlan(
  topics: readonly PretestTopic[],
  plan: PretestPlan,
  correct: Readonly<Record<string, boolean>>,
  settings?: EngineSettingsInput,
): TopicResult[] {
  const questions = usableItems(plan.questions);
  return uniqueTopics(topics).map((topic) => {
    const levels = PRETEST_LEVELS.map((level): LevelResult => {
      const asked = questions.filter((item) => item.topic === topic.id && item.level === level && Object.hasOwn(correct, item.id));
      return { level, asked: asked.length, right: asked.filter((item) => correct[item.id]).length };
    });
    return { topic: topic.id, verdict: topicVerdict(levels, settings), levels };
  });
}

export interface Grouped {
  solid: TopicResult[];
  learn: TopicResult[];
  untested: TopicResult[];
  /** The first topic worth learning, in unit order: where "Start with ..." goes. */
  firstGap: TopicResult | undefined;
}

export function groupResults(results: readonly TopicResult[]): Grouped {
  const pick = (verdict: Verdict) => results.filter((result) => result.verdict === verdict);
  return { solid: pick('solid'), learn: pick('learn'), untested: pick('untested'), firstGap: pick('learn')[0] };
}

export const LEVEL_WORDS: Readonly<Partial<Record<ThinkingLevel, string>>> = {
  understand: 'understanding the ideas',
  apply: 'using the ideas',
};

/** A short plain note for a topic worth learning: which part to look at. Never a score. */
export function learnNote(result: TopicResult): string {
  const missed = result.levels.filter((level) => level.asked > 0 && level.right < level.asked)
    .map((level) => LEVEL_WORDS[level.level]).filter((word): word is string => word !== undefined);
  return missed.length > 0 ? `Needs work on ${missed.join(' and ')}.` : 'A little more practice will help.';
}

/** The adaptive events to save: one per answered question, in the order asked, a millisecond apart so order is kept. */
export function eventsFor(
  plan: PretestPlan,
  correct: Readonly<Record<string, boolean>>,
  clock: StudyClock,
  course: string,
  moduleId: string,
  settings?: EngineSettingsInput,
): AdaptiveEvent[] {
  dayNumber(clock.day);
  return usableItems(plan.questions).filter((item) => Object.hasOwn(correct, item.id)).map((item, index): AdaptiveEvent => {
    const p = resolveScopedParams(settings, item.level, item.id).pretest;
    return {
      course, module: moduleId, lesson: item.lesson, concept: item.lesson, level: item.level, item: item.id,
      activity: PRETEST_ACTIVITY, correct: correct[item.id]!, day: clock.day, at: clock.now + index,
      technique: 'learning questions', options: Math.min(p.maxOptions, Math.max(p.minOptions, Math.floor(item.options))),
    };
  });
}

/** History from saved events for one course: every item answered, and pre-test answers per topic. */
export function historyFrom(
  events: readonly AdaptiveEvent[], course: string, topicOf: (lesson: string) => string | undefined,
): History {
  const answeredItems = new Set<string>();
  const pretestAnswers = new Map<string, number>();
  for (const event of events) {
    if (event.course !== course) continue;
    answeredItems.add(event.item);
    if (event.activity !== PRETEST_ACTIVITY) continue;
    const topic = topicOf(event.lesson);
    if (topic) pretestAnswers.set(topic, (pretestAnswers.get(topic) ?? 0) + 1);
  }
  return { answeredItems, pretestAnswers };
}
