/**
 * Accuracy scorecard for the unit pre-test and the follow-up practice (Christian's goal, 3 Dec 2026: every change to the
 * engine or the question pool can be measured, and accuracy can only go up). Pure and deterministic: no browser, network
 * or clock, no real content. Every learner, item and answer here is synthetic and seeded.
 *
 * What is real and what is modelled:
 * - REAL: the sampling (buildPlan), the verdicts (scorePlan, topicVerdict, groupResults), the saved events (eventsFor),
 *   the engine replay (recordModuleAnswer with the diagnostic weight, as src/scripts/unitmastery.ts does), the follow-up
 *   practice picker (nextStep) and the level statuses (levelStatus, isShown). Thresholds are read from the code.
 * - MODELLED (UNVERIFIED assumptions, set in LEARNERS and DEFAULTS, chosen to be plausible, never measured): how likely a
 *   synthetic learner is to answer right. The numbers measure how well the engine copes with these learners, not how
 *   real students behave. Change an assumption and the scorecard changes; compare runs with the same assumptions.
 *
 * The scale is the engine's own thinking-level scale (THINKING_LEVELS: remember, understand, apply, analyze, evaluate).
 * A learner's TRUE level on a topic is a number on it: 0 = nothing, 1 = remember, 2 = understand, 3 = apply. The engine's
 * gate (GATE_LEVELS) is understand and apply, so a topic is truly "mastered" when the true level is at least apply.
 */
import { dayNumber } from './calendar';
import type { EngineSettingsInput } from './engine-settings';
import {
  GATE_LEVELS, isShown, levelStatus, nextStep, recordModuleAnswer, THINKING_LEVELS, emptyProgress,
  type ModuleItem, type ModuleProgress, type ModuleShape, type StepHistory, type ThinkingLevel,
} from './module-path';
import {
  buildPlan, eventsFor, groupResults, MAX_MISSES, PER_LEVEL, PRETEST_LEVELS, scorePlan, seededRandom,
  type PretestItem, type PretestTopic,
} from './level-pretest';

/** The level a topic must be at, on the engine's scale, to be truly mastered: the highest gate level. */
export const rankOf = (level: ThinkingLevel): number => THINKING_LEVELS.indexOf(level) + 1;
export const MASTERED_RANK = Math.max(...GATE_LEVELS.map(rankOf));

export interface Tally { n: number; of: number }
const tally = (): Tally => ({ n: 0, of: 0 });
const add = (t: Tally, hit: boolean): void => { t.of += 1; if (hit) t.n += 1; };
export const rate = (t: Tally): number => (t.of === 0 ? 0 : t.n / t.of);
const round = (value: number, places = 4): number => Math.round(value * 10 ** places) / 10 ** places;

export type LearnerKind = 'knows nothing' | 'partial' | 'mastered' | 'uneven' | 'pure guesser' | 'careless expert';
export const LEARNER_KINDS: readonly LearnerKind[] = ['knows nothing', 'partial', 'mastered', 'uneven', 'pure guesser', 'careless expert'];

/** How a synthetic learner answers. All of these are UNVERIFIED modelling assumptions. */
interface Behaviour {
  /** A learner who has the level answers wrong anyway this often. */
  slip: number;
  /** Test-taking skill on top of a blind guess (ruling out options). */
  testwise: number;
  /** Extra chance when the item is exactly one level above the true level (partly knowing it). */
  near: number;
}
const BEHAVIOUR: Readonly<Record<LearnerKind, Behaviour>> = {
  'knows nothing': { slip: 0.05, testwise: 0.05, near: 0.15 },
  partial: { slip: 0.05, testwise: 0.05, near: 0.15 },
  mastered: { slip: 0.05, testwise: 0.05, near: 0.15 },
  uneven: { slip: 0.05, testwise: 0.05, near: 0.15 },
  'pure guesser': { slip: 0, testwise: 0, near: 0 },
  'careless expert': { slip: 0.15, testwise: 0.05, near: 0.15 },
};

export interface Learner { kind: LearnerKind; truth: readonly number[]; behaviour: Behaviour }

/** The true level per topic for each kind of learner (partial is at remember or understand, uneven is random per topic). */
export function makeLearner(kind: LearnerKind, topics: number, random: () => number): Learner {
  const pick = (levels: readonly number[]): number => levels[Math.floor(random() * levels.length)]!;
  let truth: number[];
  switch (kind) {
    case 'knows nothing': case 'pure guesser': truth = Array(topics).fill(0); break;
    case 'mastered': case 'careless expert': truth = Array(topics).fill(MASTERED_RANK); break;
    case 'partial': { const level = pick([1, 2]); truth = Array(topics).fill(level); break; }
    case 'uneven': truth = Array.from({ length: topics }, () => pick([0, 1, 2, MASTERED_RANK])); break;
  }
  return { kind, truth, behaviour: BEHAVIOUR[kind] };
}

export interface SimItem extends PretestItem { /** 1 = discriminates fully, near 0 = right answers barely depend on knowing. */ quality: number }

export interface SimConfig {
  topics: number;
  lessonsPerTopic: number;
  /** Items per topic per pre-test level in the pool (the pre-test itself asks PER_LEVEL of them). */
  itemsPerLevel: number;
  /** Option counts the items cycle through. */
  optionCounts: readonly number[];
  /** Share of items that discriminate poorly, and how poorly (1 = fine). */
  poorShare: number;
  poorQuality: number;
  /** Extra practice-only items per lesson per gate level, on top of the pre-test pool (which practice also uses). */
  practiceExtra: number;
  /** Follow-up practice steps allowed per learner. */
  stepCap: number;
  /** Seeds per learner kind. */
  seeds: number;
  /** Include the follow-up practice run (slower). */
  practice: boolean;
}

export const DEFAULTS: SimConfig = {
  topics: 4, lessonsPerTopic: 2, itemsPerLevel: 4, optionCounts: [3, 4], poorShare: 0.2, poorQuality: 0.3,
  practiceExtra: 4, stepCap: 120, seeds: 100, practice: true,
};

const topicIds = (n: number): string[] => Array.from({ length: n }, (_, i) => `t${i + 1}`);

function makePool(config: SimConfig, random: () => number): { pretest: SimItem[]; practiceOnly: SimItem[] } {
  const pretest: SimItem[] = [];
  const practiceOnly: SimItem[] = [];
  const quality = (): number => (random() < config.poorShare ? config.poorQuality : 1);
  topicIds(config.topics).forEach((topic, ti) => {
    for (const level of PRETEST_LEVELS) {
      for (let n = 0; n < config.itemsPerLevel; n++) {
        pretest.push({ id: `${topic}-${level}-${n}`, topic, lesson: `${topic}-l${n % config.lessonsPerTopic}`, level,
          options: config.optionCounts[(n + ti) % config.optionCounts.length]!, quality: quality() });
      }
      for (let l = 0; l < config.lessonsPerTopic; l++) {
        for (let n = 0; n < config.practiceExtra; n++) {
          practiceOnly.push({ id: `${topic}-${level}-x${l}-${n}`, topic, lesson: `${topic}-l${l}`, level,
            options: config.optionCounts[(n + ti + l) % config.optionCounts.length]!, quality: quality() });
        }
      }
    }
  });
  return { pretest, practiceOnly };
}

/** Chance a learner answers an item right. A learner at or above the item's level knows it (less slips and weak items). */
export function chanceRight(learner: Learner, topicIndex: number, item: SimItem): number {
  const need = rankOf(item.level);
  const trueLevel = learner.truth[topicIndex]!;
  const guess = 1 / item.options + learner.behaviour.testwise;
  if (trueLevel >= need) return guess + (1 - learner.behaviour.slip - guess) * item.quality;
  const near = trueLevel === need - 1 ? learner.behaviour.near * item.quality : 0;
  return Math.min(0.95, guess + near);
}

const STUDY_CLOCK = { day: '2028-01-01', now: Date.UTC(2028, 0, 1, 12) } as const;
const COURSE = 'sim';
const MODULE = 'sim-unit';

/** What one learner's run produced, before it is added to the tallies. */
interface Outcome {
  verdicts: ('solid' | 'learn' | 'untested')[];
  mastered: boolean[];
  asked: number;
  /** Practice results per practised topic. Undefined when practice was not run. */
  practice?: {
    steps: number;
    stepsOnMastered: number;
    shownNotMastered: number;
    shownLevels: number;
    masteredNotShown: number;
    masteredLevels: number;
    cleared: boolean[];
  };
}

function replay(events: ReturnType<typeof eventsFor>, settings?: EngineSettingsInput): ModuleProgress {
  // The same replay as src/scripts/unitmastery.ts: each pre-test answer is diagnostic evidence at the engine's weight.
  let progress: ModuleProgress = { ...emptyProgress(), watched: true, read: true, diagnosed: true };
  for (const event of events) {
    progress = recordModuleAnswer(
      progress,
      event.lesson,
      event.level,
      event.correct,
      {
        itemId: event.item,
        source: 'diagnostic',
        clock: { now: event.at, day: event.day },
        ...(event.technique ? { technique: event.technique } : {}),
        ...(event.options ? { options: event.options } : {}),
      },
      settings,
    );
  }
  return progress;
}

function runLearner(
  config: SimConfig,
  learner: Learner,
  seed: string,
  pool: ReturnType<typeof makePool>,
  settings?: EngineSettingsInput,
): Outcome {
  const topics: PretestTopic[] = topicIds(config.topics).map((id) => ({ id, title: id, href: `/${id}` }));
  const topicIndex = new Map(topics.map((topic, i) => [topic.id, i]));
  const byId = new Map([...pool.pretest, ...pool.practiceOnly].map((item) => [item.id, item]));
  const answer = seededRandom(`${seed}:answers`);
  const respond = (item: SimItem): boolean => answer() < chanceRight(learner, topicIndex.get(item.topic)!, item);

  const plan = buildPlan(topics, pool.pretest, `${seed}:plan`, undefined, settings);
  const correct: Record<string, boolean> = {};
  for (const question of plan.questions) correct[question.id] = respond(byId.get(question.id)!);
  const results = scorePlan(topics, plan, correct, settings);
  groupResults(results);
  const outcome: Outcome = {
    verdicts: results.map((result) => result.verdict),
    mastered: learner.truth.map((level) => level >= MASTERED_RANK),
    asked: plan.questions.length,
  };
  if (!config.practice) return outcome;

  // Follow-up practice: every topic not told "solid" goes to the real picker, over the pre-test pool plus practice-only items.
  let progress = replay(eventsFor(plan, correct, STUDY_CLOCK, COURSE, MODULE, settings), settings);
  const practised = results.filter((result) => result.verdict !== 'solid').map((result) => result.topic);
  const lessonsOf = (topic: string): string[] => Array.from({ length: config.lessonsPerTopic }, (_, l) => `${topic}-l${l}`);
  const concepts = practised.flatMap(lessonsOf);
  const shape: ModuleShape = { concepts, practiceTechniques: [] };
  const items: ModuleItem[] = [...pool.pretest, ...pool.practiceOnly]
    .filter((item) => practised.includes(item.topic))
    .map((item) => ({ id: item.id, concept: item.lesson, level: item.level, technique: 'learning questions' }));
  const pick = seededRandom(`${seed}:pick`);
  let history: StepHistory = { usedIds: [], recentTechniques: [], recentConcepts: [] };
  let steps = 0;
  let stepsOnMastered = 0;
  while (practised.length > 0 && steps < config.stepCap) {
    const next = nextStep(shape, progress, items, history, pick, GATE_LEVELS, undefined, settings);
    if (next.kind !== 'step') break;
    const item = byId.get(next.id)!;
    const right = respond(item);
    progress = recordModuleAnswer(
      progress,
      next.concept,
      next.level,
      right,
      { technique: next.technique, options: item.options, itemId: item.id },
      settings,
    );
    history = {
      usedIds: [...history.usedIds, next.id], recentTechniques: [...history.recentTechniques, next.technique],
      recentConcepts: [...(history.recentConcepts ?? []), next.concept],
    };
    steps += 1;
    if (learner.truth[topicIndex.get(item.topic)!]! >= MASTERED_RANK) stepsOnMastered += 1;
  }
  let shownNotMastered = 0;
  let shownLevels = 0;
  let masteredNotShown = 0;
  let masteredLevels = 0;
  const cleared = topics.map((topic, ti) => {
    if (results[ti]!.verdict === 'solid') return true;
    let all = true;
    for (const lesson of lessonsOf(topic.id)) {
      for (const level of GATE_LEVELS) {
        const shown = isShown(levelStatus(progress.concepts.get(lesson)?.[level], undefined, settings, level));
        const truly = learner.truth[ti]! >= rankOf(level);
        if (shown) { shownLevels += 1; if (!truly) shownNotMastered += 1; } else all = false;
        if (truly) { masteredLevels += 1; if (!shown) masteredNotShown += 1; }
      }
    }
    return all;
  });
  outcome.practice = { steps, stepsOnMastered, shownNotMastered, shownLevels, masteredNotShown, masteredLevels, cleared };
  return outcome;
}

export interface ProfileCard {
  kind: LearnerKind;
  learners: number;
  /** Topics told "already solid" that the learner has not mastered, of topics not mastered. THE harmful error. */
  falseSolid: Tally;
  /** Topics told "worth learning" that the learner has mastered, of topics mastered. Wasted time. */
  falseLearn: Tally;
  /** The verdict matches the truth (solid exactly when mastered), of all topics. */
  agreement: Tally;
  /** Learners with at least one false "already solid" topic, of learners with at least one topic not mastered. */
  learnersWithFalseSolid: Tally;
  questions: number;
  /** After follow-up practice (only when run): levels shown though not truly mastered, of levels shown. */
  practiceFalseShown?: Tally;
  /** After follow-up practice: truly mastered levels not shown, of truly mastered levels in practised topics. */
  practiceMissedMastery?: Tally;
  /** Not mastered but cleared (told solid, or every gate level shown after practice), of topics not mastered. */
  endFalseCleared?: Tally;
  /** Mean follow-up practice steps, and mean steps spent on topics the learner had already mastered. */
  practiceSteps?: number;
  practiceStepsWasted?: number;
}

export interface Cohort { config: SimConfig; profiles: ProfileCard[]; overall: ProfileCard }

function emptyCard(kind: LearnerKind, practice: boolean): ProfileCard & { _q: number; _s: number; _w: number } {
  return {
    kind, learners: 0, falseSolid: tally(), falseLearn: tally(), agreement: tally(), learnersWithFalseSolid: tally(), questions: 0,
    ...(practice ? { practiceFalseShown: tally(), practiceMissedMastery: tally(), endFalseCleared: tally(), practiceSteps: 0, practiceStepsWasted: 0 } : {}),
    _q: 0, _s: 0, _w: 0,
  };
}

function absorb(card: ReturnType<typeof emptyCard>, outcome: Outcome): void {
  card.learners += 1;
  card._q += outcome.asked;
  let anyFalse = false;
  let anyNotMastered = false;
  outcome.verdicts.forEach((verdict, i) => {
    const mastered = outcome.mastered[i]!;
    const solid = verdict === 'solid';
    if (!mastered) { anyNotMastered = true; add(card.falseSolid, solid); if (solid) anyFalse = true; } else add(card.falseLearn, !solid);
    add(card.agreement, solid === mastered);
    if (outcome.practice) add(card.endFalseCleared!, !mastered && outcome.practice.cleared[i]!);
  });
  if (anyNotMastered) add(card.learnersWithFalseSolid, anyFalse);
  const practice = outcome.practice;
  if (practice) {
    card.practiceFalseShown!.n += practice.shownNotMastered; card.practiceFalseShown!.of += practice.shownLevels;
    card.practiceMissedMastery!.n += practice.masteredNotShown; card.practiceMissedMastery!.of += practice.masteredLevels;
    card._s += practice.steps; card._w += practice.stepsOnMastered;
  }
}

function finish(card: ReturnType<typeof emptyCard>): ProfileCard {
  const { _q, _s, _w, ...rest } = card;
  const per = card.learners === 0 ? 0 : 1 / card.learners;
  return { ...rest, questions: round(_q * per, 2), ...(card.practiceSteps !== undefined ? { practiceSteps: round(_s * per, 2), practiceStepsWasted: round(_w * per, 2) } : {}) };
}

/** Runs every kind of learner through the pre-test (and, if configured, follow-up practice), `seeds` times each. */
export function runCohort(partial: Partial<SimConfig> = {}, settings?: EngineSettingsInput): Cohort {
  const config: SimConfig = { ...DEFAULTS, ...partial };
  const cards = new Map(LEARNER_KINDS.map((kind) => [kind, emptyCard(kind, config.practice)]));
  const overall = emptyCard('knows nothing', config.practice);
  for (let s = 0; s < config.seeds; s++) {
    const pool = makePool(config, seededRandom(`pool:${s}`));
    for (const kind of LEARNER_KINDS) {
      const learner = makeLearner(kind, config.topics, seededRandom(`learner:${kind}:${s}`));
      const outcome = runLearner(config, learner, `${kind}:${s}`, pool, settings);
      absorb(cards.get(kind)!, outcome);
      absorb(overall, outcome);
    }
  }
  return { config, profiles: LEARNER_KINDS.map((kind) => finish(cards.get(kind)!)), overall: finish(overall) };
}

/** The share of guesser topics told "already solid": the pass rate of someone who knows nothing at all. */
export const guesserPassRate = (cohort: Cohort): number => {
  const guesser = cohort.profiles.find((profile) => profile.kind === 'pure guesser')!;
  return rate(guesser.falseSolid);
};

export interface SweepRow { itemsPerLevel: number; options: number; falseSolid: number; falseLearn: number; agreement: number; guesserPass: number; questions: number }

/** Accuracy by pool size (items per topic per level) and option count, pre-test only. */
export function sweep(
  seeds: number,
  poolSizes: readonly number[] = [2, 4, 6, 8],
  optionCounts: readonly number[] = [3, 4],
  settings?: EngineSettingsInput,
): SweepRow[] {
  const rows: SweepRow[] = [];
  for (const options of optionCounts) {
    for (const itemsPerLevel of poolSizes) {
      const cohort = runCohort({ seeds, itemsPerLevel, optionCounts: [options], practice: false }, settings);
      rows.push({
        itemsPerLevel, options, falseSolid: round(rate(cohort.overall.falseSolid)), falseLearn: round(rate(cohort.overall.falseLearn)),
        agreement: round(rate(cohort.overall.agreement)), guesserPass: round(guesserPassRate(cohort)), questions: cohort.overall.questions,
      });
    }
  }
  return rows;
}

export interface WhatIf { label: string; perLevel: number; maxMisses: number; falseSolid: number; falseLearn: number; agreement: number; guesserPass: number; questionsPerTopic: number }

/**
 * Candidate sample sizes and miss rules on a common 8-item-per-level pool (using its own sampler, the first k of a seeded
 * shuffle per topic and level, no lesson spread), so every row, including today's rule, is measured the same way.
 */
export function whatIfs(seeds: number): WhatIf[] {
  const raw = [
    { label: '2 per level, no misses', perLevel: 2, maxMisses: 0 },
    { label: '3 per level, no misses', perLevel: 3, maxMisses: 0 },
    { label: '4 per level, no misses', perLevel: 4, maxMisses: 0 },
    { label: '4 per level, one miss allowed in total', perLevel: 4, maxMisses: 1 },
    { label: '6 per level, one miss allowed in total', perLevel: 6, maxMisses: 1 },
  ];
  const variants: { label: string; perLevel: number; maxMisses: number }[] = raw.map((variant) => ({
    ...variant,
    label: variant.perLevel === PER_LEVEL && variant.maxMisses === MAX_MISSES ? `Today's rule (${variant.label})` : variant.label,
  }));
  const config: SimConfig = { ...DEFAULTS, itemsPerLevel: 8, practice: false };
  const kinds = LEARNER_KINDS;
  return variants.map((variant) => {
    const falseSolid = tally(); const falseLearn = tally(); const agreement = tally(); const guesser = tally();
    for (let s = 0; s < seeds; s++) {
      const pool = makePool(config, seededRandom(`pool:${s}`));
      for (const kind of kinds) {
        const learner = makeLearner(kind, config.topics, seededRandom(`learner:${kind}:${s}`));
        const answer = seededRandom(`${kind}:${s}:whatif`);
        const shuffle = seededRandom(`${kind}:${s}:shuffle`);
        topicIds(config.topics).forEach((topic, ti) => {
          let misses = 0;
          for (const level of PRETEST_LEVELS) {
            const items = pool.pretest.filter((item) => item.topic === topic && item.level === level)
              .map((item) => ({ item, key: shuffle() })).sort((a, b) => a.key - b.key).slice(0, variant.perLevel);
            for (const { item } of items) if (!(answer() < chanceRight(learner, ti, item))) misses += 1;
          }
          const solid = misses <= variant.maxMisses;
          const mastered = learner.truth[ti]! >= MASTERED_RANK;
          if (!mastered) add(falseSolid, solid); else add(falseLearn, !solid);
          add(agreement, solid === mastered);
          if (kind === 'pure guesser') add(guesser, solid);
        });
      }
    }
    return {
      ...variant, falseSolid: round(rate(falseSolid)), falseLearn: round(rate(falseLearn)), agreement: round(rate(agreement)),
      guesserPass: round(rate(guesser)), questionsPerTopic: variant.perLevel * PRETEST_LEVELS.length,
    };
  });
}

/** The numbers the ratchet test and the document both quote. */
export interface Headline {
  falseSolid: number; falseLearn: number; agreement: number; guesserPass: number; questions: number;
  endFalseCleared?: number; practiceFalseShown?: number; practiceSteps?: number;
}
export function headline(cohort: Cohort): Headline {
  const o = cohort.overall;
  return {
    falseSolid: round(rate(o.falseSolid)), falseLearn: round(rate(o.falseLearn)), agreement: round(rate(o.agreement)),
    guesserPass: round(guesserPassRate(cohort)), questions: o.questions,
    ...(o.endFalseCleared ? { endFalseCleared: round(rate(o.endFalseCleared)) } : {}),
    ...(o.practiceFalseShown ? { practiceFalseShown: round(rate(o.practiceFalseShown)) } : {}),
    ...(o.practiceSteps !== undefined ? { practiceSteps: o.practiceSteps } : {}),
  };
}

/** The settings the ratchet and the document use, so both quote the same run. */
export const CANONICAL: Partial<SimConfig> = { seeds: 300 };
export const SWEEP_SEEDS = 300;
export const WHATIF_SEEDS = 300;

export interface Scorecard { cohort: Cohort; sweep: SweepRow[]; whatIf: WhatIf[]; noPoorItems: Headline; headline: Headline }

export function buildScorecard(): Scorecard {
  const cohort = runCohort(CANONICAL);
  const noPoor = runCohort({ ...CANONICAL, poorShare: 0, practice: false });
  return { cohort, sweep: sweep(SWEEP_SEEDS), whatIf: whatIfs(WHATIF_SEEDS), noPoorItems: headline(noPoor), headline: headline(cohort) };
}

const pct = (value: number, places = 1): string => `${(value * 100).toFixed(places)}%`;
const tallyText = (t: Tally | undefined): string => (t ? `${pct(rate(t))} (${t.n}/${t.of})` : 'n/a');

/** A small plain-text table for the terminal. */
export function consoleTable(card: Scorecard): string {
  const lines = ['Pre-test accuracy scorecard (synthetic learners; see docs/learning/pretest-accuracy.md)', ''];
  const head = ['learner', 'false solid', 'false learn', 'agree', 'steps'];
  const rows = [...card.cohort.profiles, card.cohort.overall].map((p, i, all) => [
    i === all.length - 1 ? 'ALL (pooled)' : p.kind, pct(rate(p.falseSolid)), pct(rate(p.falseLearn)), pct(rate(p.agreement)), String(p.practiceSteps ?? '-'),
  ]);
  const widths = head.map((h, c) => Math.max(h.length, ...rows.map((r) => r[c]!.length)));
  const fmt = (r: string[]): string => r.map((cell, c) => cell.padEnd(widths[c]!)).join('  ');
  lines.push(fmt(head), ...rows.map(fmt), '');
  lines.push(`guesser pass rate: ${pct(card.headline.guesserPass)}   questions asked: ${card.headline.questions}`);
  lines.push('', 'pool size x options (false solid / agreement):');
  for (const row of card.sweep) lines.push(`  ${row.itemsPerLevel} items/level, ${row.options} options: ${pct(row.falseSolid)} / ${pct(row.agreement)}`);
  return lines.join('\n');
}

interface Lever { name: string; effect: number; detail: string }

/** Levers ranked by how many points of agreement each would add in the simulation, with the effect on false "already solid". */
export function levers(card: Scorecard): Lever[] {
  const find = (itemsPerLevel: number, options: number): SweepRow => card.sweep.find((r) => r.itemsPerLevel === itemsPerLevel && r.options === options)!;
  const what = (perLevel: number, maxMisses: number): WhatIf => card.whatIf.find((w) => w.perLevel === perLevel && w.maxMisses === maxMisses)!;
  const today = what(PER_LEVEL, MAX_MISSES) ?? what(PER_LEVEL, 0);
  const bestOther = card.whatIf
    .filter((w) => w.perLevel !== today.perLevel || w.maxMisses !== today.maxMisses)
    .sort((a, b) => b.agreement - a.agreement)[0]!;
  const minPool = card.sweep.find((r) => r.options === 4 && r.itemsPerLevel >= PER_LEVEL) ?? find(8, 4);
  const list: Lever[] = [
    {
      name: `Threshold and sample size (${today.perLevel} per level, ${today.maxMisses === 1 ? 'one miss allowed' : `${today.maxMisses} misses allowed`})`,
      effect: bestOther.agreement - today.agreement,
      detail: `Current rule gives agreement ${pct(today.agreement)}, false "worth learning" ${pct(today.falseLearn)}, and false "already solid" ${pct(today.falseSolid)} at ${today.questionsPerTopic} questions per topic. The closest alternative tested (${bestOther.label}) is ${pct(bestOther.agreement)} (${pct(bestOther.falseSolid)} false solid); requiring 0 misses at 4 per level drops agreement to ${pct(what(4, 0).agreement)}.`,
    },
    {
      name: 'Guess odds on 3-option items',
      effect: find(4, 4).agreement - find(4, 3).agreement,
      detail: `With 3 options false "already solid" is ${pct(find(4, 3).falseSolid)} and agreement ${pct(find(4, 3).agreement)}; with 4 options ${pct(find(4, 4).falseSolid)} and ${pct(find(4, 4).agreement)}. The guesser pass rate goes from ${pct(find(4, 3).guesserPass)} to ${pct(find(4, 4).guesserPass)}.`,
    },
    {
      name: 'Poorly discriminating items',
      effect: card.noPoorItems.agreement - card.headline.agreement,
      detail: `With no poor items (instead of 20%) agreement would be ${pct(card.noPoorItems.agreement)} instead of ${pct(card.headline.agreement)}; false "already solid" would be ${pct(card.noPoorItems.falseSolid)} instead of ${pct(card.headline.falseSolid)}. Weak items mostly cost agreement by failing people who know the topic.`,
    },
    {
      name: 'Pool size beyond what is asked',
      effect: find(8, 4).agreement - minPool.agreement,
      detail: `Going from ${minPool.itemsPerLevel} to 8 items per level (4 options) moves agreement from ${pct(minPool.agreement)} to ${pct(find(8, 4).agreement)}: the pre-test still asks ${PER_LEVEL} per level once a pool reaches ${PER_LEVEL} items per level, so a bigger pool changes which items are asked, not how many. Differences here are noise.`,
    },
  ];
  return list.sort((a, b) => b.effect - a.effect);
}

/** The document text. `date` is passed in so the same numbers always give the same text. */
export function renderDocument(card: Scorecard, date: string): string {
  const c = card.cohort;
  const h = card.headline;
  const out: string[] = [];
  out.push('# Pre-test accuracy scorecard', '');
  out.push(`Date: ${date}`, '');
  out.push(
    'Generated by `npm run accuracy` from synthetic learners and synthetic items. No real questions, answer keys or clinical content are used. ' +
    'The thresholds come from the engine code (`level-pretest.ts`, `module-path.ts`); how learners answer is a set of **unverified modelling assumptions** ' +
    '(see the end), so these numbers measure how the engine copes with those learners, not how real students behave. Compare runs, not absolutes. ' +
    'A test (`tests/unit/pretest-accuracy.test.ts`) fails if a change makes the false "already solid" rate or the agreement worse than the baseline.', '',
  );
  out.push(
    `Setup: ${c.config.topics} topics, ${c.config.lessonsPerTopic} lessons per topic, ${c.config.itemsPerLevel} items per topic per level, items alternate 3 and 4 options, ` +
    `20% of items discriminate poorly, ${c.config.seeds} seeds for each of the 6 learner kinds. True level uses the engine's scale ` +
    `(remember 1, understand 2, apply 3); a topic is mastered at apply (the engine's gate is understand and apply).`, '',
  );
  out.push('## Headline', '');
  out.push('| Measure | Now |', '| --- | --- |');
  out.push(`| False "already solid" (told to skip a topic not mastered); the most harmful error | ${tallyText(c.overall.falseSolid)} |`);
  out.push(`| False "worth learning" (told to study a topic already mastered); wasted time | ${tallyText(c.overall.falseLearn)} |`);
  out.push(`| Agreement with the true level (solid exactly when mastered) | ${tallyText(c.overall.agreement)} |`);
  out.push(`| Pure guesser pass rate (topics told "already solid") | ${pct(h.guesserPass)} |`);
  out.push(`| Questions asked | ${h.questions} per sitting |`);
  out.push(`| Not mastered but cleared by the end (told solid, or every gate level shown after follow-up practice) | ${tallyText(c.overall.endFalseCleared)} |`);
  out.push(`| Follow-up practice: levels shown though not mastered | ${tallyText(c.overall.practiceFalseShown)} |`);
  out.push(`| Follow-up practice: mean steps (of which on topics already mastered) | ${c.overall.practiceSteps} (${c.overall.practiceStepsWasted}) |`, '');
  out.push('## By learner kind', '');
  out.push('| Learner | False solid | False learn | Agreement | Learners with a false solid | Practice steps |', '| --- | --- | --- | --- | --- | --- |');
  for (const p of c.profiles) {
    out.push(`| ${p.kind} | ${tallyText(p.falseSolid)} | ${tallyText(p.falseLearn)} | ${tallyText(p.agreement)} | ${tallyText(p.learnersWithFalseSolid)} | ${p.practiceSteps} |`);
  }
  out.push('', '"False solid" is out of topics not mastered; "false learn" is out of topics mastered; 0/0 means that kind of learner has no topics in that group.', '');
  out.push('## Pool size and option count (pre-test only)', '');
  out.push('| Items per level | Options | False solid | False learn | Agreement | Guesser pass |', '| --- | --- | --- | --- | --- | --- |');
  for (const r of card.sweep) out.push(`| ${r.itemsPerLevel} | ${r.options} | ${pct(r.falseSolid)} | ${pct(r.falseLearn)} | ${pct(r.agreement)} | ${pct(r.guesserPass)} |`);
  out.push('', `The pre-test asks ${PER_LEVEL} questions per level once a pool reaches ${PER_LEVEL} items per level (smaller pools are untested), so a bigger pool changes which items are asked, not how many.`, '');
  out.push('## What limits accuracy most right now', '');
  out.push('Ranked by how many points of agreement each lever would add in the simulation; the effect on false "already solid" is in each line.', '');
  levers(card).forEach((lever, i) => out.push(`${i + 1}. **${lever.name}** (${(lever.effect * 100).toFixed(1)} points). ${lever.detail}`));
  out.push('', '## Sample sizes and miss rules tested', '');
  out.push('Simulated across candidate rules with a separate sampler on a pool of 8 items per level.', '');
  out.push('| Rule | Questions per topic | False solid | False learn | Agreement | Guesser pass |', '| --- | --- | --- | --- | --- | --- |');
  for (const w of card.whatIf) out.push(`| ${w.label} | ${w.questionsPerTopic} | ${pct(w.falseSolid)} | ${pct(w.falseLearn)} | ${pct(w.agreement)} | ${pct(w.guesserPass)} |`);
  out.push('', '## Assumptions (all unverified)', '');
  out.push(
    '- A learner at or above an item\'s level answers right with the slip rate removed (5%; the careless expert 15%). Below it, a learner guesses at 1 / options plus 5% test-taking skill (the pure guesser gets no skill).',
    '- One level below an item, a learner has an extra 15% chance (partly knowing it). This is what lets a partial learner pass an apply question.',
    '- A poorly discriminating item (20% of items) only 30% of the way separates knowing from not knowing.',
    '- Learners do not learn or forget during the run, so the truth stays fixed and the engine is judged against it.',
    '- Follow-up practice uses the real picker (`nextStep`) with the pre-test items plus 4 practice-only items per lesson per level, up to 120 steps; the pre-test answers are replayed as diagnostic evidence, as the site does.',
    '',
  );
  return out.join('\n');
}

/** Used by the script and the test to check the day format the clock needs. */
export const sampleDayNumber = dayNumber(STUDY_CLOCK.day);

/** What the ratchet test stores: the numbers that may never get worse, and the run that made them. */
export interface Baseline { note: string; seeds: number; falseSolid: number; agreement: number; endFalseCleared: number }
export const baselineFrom = (card: Scorecard): Baseline => ({
  note: 'Pre-test accuracy ratchet. Change only by running `npm run accuracy -- --baseline` and getting the edit reviewed.',
  seeds: card.cohort.config.seeds, falseSolid: card.headline.falseSolid, agreement: card.headline.agreement,
  endFalseCleared: card.headline.endFalseCleared ?? 0,
});
