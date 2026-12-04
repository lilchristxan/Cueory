import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_ENGINE_SETTINGS,
  hasScopedOverride,
  resolveEngineSettings,
  type EngineSettingsInput,
} from '../../src/islands/adaptive-learning/engine-settings';
import {
  CUE_SHARE,
  DEFAULT_EVIDENCE_WEIGHT,
  DEFAULT_OPTIONS,
  EVIDENCE_WEIGHT,
  FADE_SHARE,
  LOWER_BOUND_PERCENTILE,
  OVERDUE_GRACE_DAYS,
  RECENT_WINDOW,
  SAME_CONCEPT_RUN,
  SAME_TECHNIQUE_RUN,
  SHOWN_AFTER,
  SLIP_MISS_SHARE,
  SLIP_RUN,
  SOURCE_WEIGHT,
  STRONG_LOWER_BOUND,
  SUFFICIENT_EVIDENCE,
  SUFFICIENT_LOWER_BOUND,
  GAP_BELOW_MEAN,
  TRANSFER_SHARE,
  TRANSFER_WINDOW,
  cardOverdue,
  credibleLowerBound,
  emptyProgress,
  evidenceWeight,
  levelAssessment,
  levelStatus,
  nextStep,
  overdueCards,
  posterior,
  recordLevelAnswer,
  recordModuleAnswer,
  stageOf,
  type LevelEvidence,
  type ModuleItem,
  type ModuleShape,
} from '../../src/islands/adaptive-learning/module-path';
import {
  RECALL_TARGET,
  cardMastered,
  conceptMastered,
  recordAnswer,
  type CardMemory,
} from '../../src/islands/adaptive-learning/memory';
import { reviewDue } from '../../src/islands/adaptive-learning/scheduler';
import { SESSION_LIMIT, selectPractice, type PracticeItem, type PracticeSession } from '../../src/islands/adaptive-learning/selector';
import {
  REST_DAYS_PER_WEEK,
  SETS_BEFORE_BREAK,
  SET_SIZE,
  TIRED_DROP,
  breakSuggestion,
  dailyGoalSets,
  momentsAfterSet,
  streak,
} from '../../src/islands/adaptive-learning/momentum';
import {
  MAX_TOPICS,
  MIN_TOPICS,
  PER_LEVEL,
  availability,
  buildPlan,
  eventsFor,
  scorePlan,
  testableTopics,
  topicVerdict,
  type PretestItem,
  type PretestTopic,
} from '../../src/islands/adaptive-learning/level-pretest';
import { estimateLevel } from '../../src/islands/adaptive-learning/level-test';
import {
  MASTERY_MIN_ASKED,
  PRETEST_MAX_QUESTIONS,
  PRETEST_PER_LESSON,
  pretestStatus,
  savedStatuses,
  scorePretest,
  selectPretest,
} from '../../src/islands/adaptive-learning/pretest';
import { MAX_PRETEST_ASKED } from '../../src/scripts/adaptivestore';
import { courseGuide } from '../../src/islands/adaptive-learning/course-guide';
import { runCohort } from '../../src/islands/adaptive-learning/pretest-accuracy';

const DAY_MS = 86_400_000;
const clockAt = (day: string, offsetDays = 0) => ({ day, now: Date.parse(`${day}T12:00:00.000Z`) + offsetDays * DAY_MS });

function leafPaths(value: unknown, prefix = ''): string[] {
  if (!value || typeof value !== 'object') return [prefix];
  const entries = Object.entries(value as Record<string, unknown>);
  if (entries.length === 0) return [];
  return entries.flatMap(([k, v]) => leafPaths(v, prefix ? `${prefix}.${k}` : k));
}

describe('engine-settings', () => {
  it('exposes frozen defaults matching every legacy constant and documents every key', () => {
    expect(Object.isFrozen(DEFAULT_ENGINE_SETTINGS)).toBe(true);
    expect(Object.isFrozen(DEFAULT_ENGINE_SETTINGS.weights.byTechnique)).toBe(true);

    expect(SHOWN_AFTER).toBe(2);
    expect(RECENT_WINDOW).toBe(20);
    expect(TRANSFER_WINDOW).toBe(6);
    expect(SUFFICIENT_LOWER_BOUND).toBe(0.7);
    expect(LOWER_BOUND_PERCENTILE).toBe(0.1);
    expect(SUFFICIENT_EVIDENCE).toBe(3);
    expect(STRONG_LOWER_BOUND).toBe(0.8);
    expect(GAP_BELOW_MEAN).toBe(0.5);
    expect(TRANSFER_SHARE).toBe(0.5);
    expect(CUE_SHARE).toBe(0.5);
    expect(FADE_SHARE).toBe(1);
    expect(OVERDUE_GRACE_DAYS).toBe(0);
    expect(EVIDENCE_WEIGHT).toEqual({
      flashcards: 0.5,
      'label it': 0.75,
      'fill in the blank': 0.75,
      matching: 0.5,
      'learning questions': 1,
      'case questions': 1.25,
    });
    expect(SOURCE_WEIGHT).toEqual({ diagnostic: 1, 'practice exam': 1.25 });
    expect(DEFAULT_EVIDENCE_WEIGHT).toBe(1);
    expect(DEFAULT_OPTIONS).toBe(4);
    expect(SLIP_RUN).toBe(4);
    expect(SLIP_MISS_SHARE).toBe(0.5);
    expect(SAME_CONCEPT_RUN).toBe(2);
    expect(SAME_TECHNIQUE_RUN).toBe(2);
    expect(RECALL_TARGET).toBe(0.8);
    expect(SESSION_LIMIT).toBe(20);
    expect(PER_LEVEL).toBe(4);
    expect(MIN_TOPICS).toBe(2);
    expect(MAX_TOPICS).toBe(6);
    expect(SET_SIZE).toBe(5);
    expect(SETS_BEFORE_BREAK).toBe(4);
    expect(REST_DAYS_PER_WEEK).toBe(2);
    expect(TIRED_DROP).toBe(0.2);

    const doc = readFileSync(resolve('docs/learning/engine-settings.md'), 'utf8');
    const paths = leafPaths(DEFAULT_ENGINE_SETTINGS).filter((p) => !p.startsWith('byLevel') && !p.startsWith('byItem'));
    expect(paths.length).toBeGreaterThan(30);
    for (const key of [...paths, 'byLevel', 'byItem']) {
      const normalized = key.includes(' ') ? key.replace(/\.([^.]+ )([^.]+)$/, "['$1$2']") : key;
      expect(doc.includes(key) || doc.includes(normalized), `missing ${key} in docs/learning/engine-settings.md`).toBe(true);
    }
  });

  it('resolves overrides in precedence order default < global < byLevel < byItem without prototype leakage', () => {
    const custom: EngineSettingsInput = {
      evidence: { shownAfter: 3 },
      weights: { byTechnique: { flashcards: 0.9 } },
      byLevel: {
        understand: { evidence: { shownAfter: 4 } },
      },
      byItem: {
        q1: { evidence: { shownAfter: 1 }, weights: { byTechnique: { flashcards: 2 } } },
      },
    };

    expect(resolveEngineSettings()).toBe(DEFAULT_ENGINE_SETTINGS);
    expect(resolveEngineSettings(custom, { level: 'remember', itemId: 'other' }).evidence.shownAfter).toBe(3);
    expect(resolveEngineSettings(custom, { level: 'understand', itemId: 'other' }).evidence.shownAfter).toBe(4);
    expect(resolveEngineSettings(custom, { level: 'understand', itemId: 'q1' }).evidence.shownAfter).toBe(1);
    expect(resolveEngineSettings(custom, { level: 'understand', itemId: 'q1' }).weights.byTechnique.flashcards).toBe(2);
    expect(resolveEngineSettings(custom, { level: 'understand', itemId: 'q1' }).weights.byTechnique.matching).toBe(0.5);
    expect(resolveEngineSettings(custom, { itemId: 'toString' }).evidence.shownAfter).toBe(3);
    expect(resolveEngineSettings(custom, { itemId: '__proto__' }).evidence.shownAfter).toBe(3);
    expect(hasScopedOverride(custom, 'byItem', 'q1', 'evidence', 'shownAfter')).toBe(true);
    expect(hasScopedOverride(custom, 'byItem', 'constructor', 'evidence', 'shownAfter')).toBe(false);
  });

  it('isolates weight, guess, slip, transfer, and window overrides to only their targeted scope', () => {
    const custom: EngineSettingsInput = {
      weights: { bySource: { diagnostic: 1.5 }, cueShare: 0.25 },
      guess: { defaultOptions: 2, referenceOptions: 4, minOptions: 2, maxMultiplier: 1 },
      slips: { runLength: 2, missShare: 0.1 },
      evidence: { recentWindow: 3, transferWindow: 1, transferShare: 0.25, priorAlpha: 2, priorBeta: 1 },
      byLevel: {
        remember: { weights: { byTechnique: { flashcards: 1.4 } }, evidence: { shownAfter: 1 } },
      },
      byItem: {
        'item-b': {
          weights: { byTechnique: { 'learning questions': 2.5 } },
          slips: { missShare: 0.9 },
        },
      },
    };

    expect(evidenceWeight(true, { source: 'diagnostic' }, custom)).toBe(1.5);
    expect(evidenceWeight(true, { technique: 'flashcards', cued: true }, custom, 'remember')).toBeCloseTo(1.4 * 0.25);
    expect(evidenceWeight(true, { technique: 'flashcards', cued: true }, custom, 'apply')).toBeCloseTo(0.5 * 0.25);
    expect(evidenceWeight(true, { technique: 'learning questions' }, custom, 'apply')).toBeCloseTo(2 / 3);
    expect(evidenceWeight(true, { technique: 'learning questions', itemId: 'item-b', options: 4 }, custom, 'apply')).toBe(2.5);
    expect(evidenceWeight(true, { technique: 'learning questions', itemId: 'item-a', options: 4 }, custom, 'apply')).toBe(1);

    // Slip share per item affects only that item while default records omit slipShare property.
    let defEv = recordLevelAnswer(undefined, true, { itemId: 'd1', technique: 'learning questions' });
    for (const id of ['d2', 'd3', 'd4']) {
      defEv = recordLevelAnswer(defEv, true, { itemId: id, technique: 'learning questions' });
    }
    defEv = recordLevelAnswer(defEv, false, { itemId: 'd5', technique: 'learning questions' });
    expect(defEv.recent.at(-1)?.slip).toBe(true);
    expect(Object.hasOwn(defEv.recent.at(-1)!, 'slipShare')).toBe(false);

    let evItem = recordLevelAnswer(undefined, true, { itemId: 'a1', technique: 'learning questions' }, custom, 'apply');
    evItem = recordLevelAnswer(evItem, true, { itemId: 'a2', technique: 'learning questions' }, custom, 'apply');
    evItem = recordLevelAnswer(evItem, false, { itemId: 'item-b', technique: 'learning questions' }, custom, 'apply');
    const slipPost = posterior(evItem, custom, 'apply');
    // priorAlpha = 2, 2 right on learning questions (4 options omitted -> defaultOptions 2 => 2/3 each);
    // 1 miss (slip because runLength=2) on item-b with base=2.5 and byItem.slipShare=0.9 => missed=2.25, priorBeta=1
    expect(slipPost.alpha).toBeCloseTo(2 + (2 / 3) * 2);
    expect(slipPost.beta).toBeCloseTo(1 + 2.5 * 0.9);
    // Unoverridden item 'a3' uses custom.slips.missShare = 0.1 and base = 1
    let evOther = recordLevelAnswer(undefined, true, { itemId: 'a1', technique: 'learning questions', options: 4 }, custom, 'apply');
    evOther = recordLevelAnswer(evOther, true, { itemId: 'a2', technique: 'learning questions', options: 4 }, custom, 'apply');
    evOther = recordLevelAnswer(evOther, false, { itemId: 'a3', technique: 'learning questions', options: 4 }, custom, 'apply');
    expect(posterior(evOther, custom, 'apply').beta).toBeCloseTo(1 + 1 * 0.1);

    // Level isolation for recentWindow, transferWindow, transferShare, and byLevel shownAfter=1 on remember only
    let progress = emptyProgress();
    for (const i of [1, 2, 3, 4]) {
      progress = recordModuleAnswer(progress, 'c1', 'apply', true, { itemId: `ap-${i}`, technique: 'case questions' }, custom);
    }
    const remEv = progress.concepts.get('c1')?.remember;
    const undEv = progress.concepts.get('c1')?.understand;
    const appEv = progress.concepts.get('c1')?.apply;
    expect(appEv?.recent.filter((r) => r.direct).length).toBe(3);
    expect(undEv?.recent.filter((r) => !r.direct).length).toBe(1);
    expect(remEv?.recent[0]?.weight).toBeCloseTo(1.25 * 0.25);

    const oneRightRem = recordLevelAnswer(undefined, true, { itemId: 'r1', technique: 'flashcards' }, custom, 'remember');
    const oneRightUnd = recordLevelAnswer(undefined, true, { itemId: 'u1', technique: 'fill in the blank' }, custom, 'understand');
    expect(posterior(oneRightRem, custom, 'remember').lastRight).toBe(true);
    expect(posterior(oneRightUnd, custom, 'understand').lastRight).toBe(false);
    expect(credibleLowerBound(5, 1, { evidence: { lowerBoundPercentile: 0.5 } })).toBeGreaterThan(
      credibleLowerBound(5, 1),
    );
  });

  it('bypasses assessmentCache when custom settings are supplied and isolates fading & item overdue overrides', () => {
    const day1 = clockAt('2028-02-01');
    const day5 = clockAt('2028-02-05');
    let ev: LevelEvidence | undefined;
    for (const id of ['c1', 'c2', 'c3', 'c4', 'c5', 'c6']) {
      ev = recordLevelAnswer(ev, true, { itemId: id, technique: 'learning questions', clock: day1 }, undefined, 'understand');
    }
    const baseAtDay5 = levelAssessment(ev, day5);
    expect(baseAtDay5.earned).toBe('sufficient');
    expect(baseAtDay5.due).toBe(true);
    expect(baseAtDay5.status).toBe('developing');

    // Overriding graceDays or strongLowerBound via settings must ignore cached default and leave subsequent default calls intact.
    const lenient: EngineSettingsInput = { fading: { overdueGraceDays: 10 }, evidence: { strongLowerBound: 0.71 } };
    const overridden = levelAssessment(ev, day5, lenient, 'understand');
    expect(overridden.due).toBe(false);
    expect(overridden.status).toBe('strong');
    expect(levelStatus(ev, day5, lenient, 'understand')).toBe('strong');
    expect(levelAssessment(ev, day5)).toEqual(baseAtDay5);

    // byLevel: only understand drops 2 statuses, apply is unaffected.
    const byLevel: EngineSettingsInput = {
      byLevel: {
        understand: { fading: { dropStatuses: 2 } },
      },
    };
    expect(levelAssessment(ev, day5, byLevel, 'understand').status).toBe('gap');
    expect(levelAssessment(ev, day5, byLevel, 'apply').status).toBe('developing');

    // byItem: longer grace period for 'c1' removes only 'c1' from overdueCards.
    const byItemGrace: EngineSettingsInput = {
      byItem: { c1: { fading: { overdueGraceDays: 20 } } },
    };
    expect(overdueCards(ev!, day5, byItemGrace, 'understand')).toEqual(['c2', 'c3', 'c4', 'c5', 'c6']);
    expect(cardOverdue(ev!.cards.c1!, day5, byItemGrace, { level: 'understand', itemId: 'c1' })).toBe(false);
    expect(cardOverdue(ev!.cards.c2!, day5, byItemGrace, { level: 'understand', itemId: 'c2' })).toBe(true);
  });

  it('threads sequencing and course-guide overrides without side effects', () => {
    const shape: ModuleShape = { concepts: ['c1', 'c2'], practiceTechniques: [] };
    const progress = { ...emptyProgress(), watched: true, read: true, diagnosed: true };
    const items: ModuleItem[] = [
      { id: 'c1-1', concept: 'c1', level: 'remember', technique: 'flashcards' },
      { id: 'c1-2', concept: 'c1', level: 'remember', technique: 'matching' },
      { id: 'c2-1', concept: 'c2', level: 'remember', technique: 'flashcards' },
    ];
    const history = { usedIds: ['c1-x'], recentTechniques: ['flashcards', 'flashcards'] as const, recentConcepts: ['c1', 'c1'] };

    // Default switches away from c1 after 2 steps
    const defStep = nextStep(shape, progress, items, history, () => 0, ['remember']);
    expect(defStep).toMatchObject({ kind: 'step', concept: 'c2' });

    // Raising sameConceptRun to 3 allows continuing c1, while byLevel on apply doesn't affect remember.
    const allow3 = nextStep(shape, progress, items, history, () => 0, ['remember'], undefined, {
      sequencing: { sameConceptRun: 3 },
      byLevel: { apply: { sequencing: { sameConceptRun: 1 } } },
    });
    expect(allow3).toMatchObject({ kind: 'step', id: 'c1-2', technique: 'matching' });

    // courseGuide forwards settings to stageOf and overdueCards
    const day1 = clockAt('2028-02-01');
    const day5 = clockAt('2028-02-05');
    let p = { ...emptyProgress(), watched: true, read: true, diagnosed: true };
    for (const level of ['understand', 'apply'] as const) {
      for (const n of [1, 2, 3, 4, 5, 6]) {
        p = recordModuleAnswer(p, 'c1', level, true, { itemId: `${level}-${n}`, technique: 'learning questions', clock: day1 });
      }
    }
    const units = [{ id: 'u1', title: 'Unit 1', topics: [{ id: 't1', title: 'T1', lessons: [{ lesson_id: 'l1', title: 'L1', row: 1 }] }] }];
    const guideDefault = courseGuide(units, new Set(['l1']), new Map([['l1', { shape: { concepts: ['c1'], practiceTechniques: [] }, progress: p }]]), day5);
    expect(guideDefault.recommended?.kind).toBe('review');
    expect(guideDefault.units[0]!.lessons[0]!.state).toBe('adaptive');

    const guideNoFade = courseGuide(
      units,
      new Set(['l1']),
      new Map([['l1', { shape: { concepts: ['c1'], practiceTechniques: [] }, progress: p }]]),
      day5,
      { fading: { overdueGraceDays: 30 } },
    );
    expect(guideNoFade.recommended?.kind).toBe('practice test');
    expect(stageOf({ concepts: ['c1'], practiceTechniques: [] }, p, day5, { fading: { overdueGraceDays: 30 } })).toBe('ready');
  });

  it('respects memory, scheduler, selector, momentum, and level-test overrides', () => {
    // Memory & Concept Mastery (including byItem)
    const d1 = clockAt('2028-03-01');
    const d2 = clockAt('2028-03-02');
    const d3 = clockAt('2028-03-03');
    const c1 = recordAnswer(recordAnswer(recordAnswer(undefined, true, d1), true, d2), true, d3);
    const c2 = recordAnswer(recordAnswer(recordAnswer(undefined, true, d1), true, d2), true, d3);
    expect(cardMastered(c1, d3)).toBe(true);
    expect(cardMastered(c1, d3, { memory: { masterySpacedSuccesses: 3 } })).toBe(false);

    const cards = new Map<string, CardMemory>([['c1', c1], ['c2', c2]]);
    expect(conceptMastered(cards, d3)).toBe(true);
    expect(conceptMastered(cards, d3, { memory: { conceptMasteredMinCards: 3 } })).toBe(false);
    expect(conceptMastered(cards, d3, { byItem: { c2: { memory: { masterySpacedSuccesses: 3 } } } })).toBe(false);

    // Scheduler
    const longCard: CardMemory = { lastAt: d2.now, lastDay: d2.day, lastCorrect: true, halfLifeDays: 30, spacedSuccesses: 2 };
    expect(reviewDue(longCard, d2)).toBe('2028-03-12');
    expect(reviewDue(longCard, d2, undefined, { scheduler: { maxIntervalDays: 20 } })).toBe('2028-03-12');
    expect(reviewDue(longCard, d2, undefined, { scheduler: { maxIntervalDays: 5 } })).toBe('2028-03-07');
    expect(reviewDue(longCard, d2, '2028-03-06', { scheduler: { examLeadDays: 2 } })).toBe('2028-03-04');

    // Selector (including per-item override)
    const items: PracticeItem[] = [
      { id: 'i1', concept: 'k1', level: 1 },
      { id: 'i2', concept: 'k2', level: 3 },
    ];
    const session: PracticeSession = {
      selections: 0,
      evidence: new Map(),
      preferredLevels: new Map(),
    };
    expect(selectPractice(items, session, d2, () => 0, { selector: { defaultPreferredLevel: 3 } })?.id).toBe('i2');
    expect(selectPractice(items, { ...session, selections: 5 }, d2, () => 0, { selector: { sessionLimit: 5 } })).toBeUndefined();
    expect(
      selectPractice(items, session, d2, () => 0, { byItem: { i2: { selector: { defaultPreferredLevel: 3 } } } })?.id,
    ).toBe('i2');

    // Momentum
    const sets = [
      { right: 5, asked: 5 },
      { right: 4, asked: 5 },
      { right: 3, asked: 5 },
      { right: 2, asked: 5 },
    ];
    expect(breakSuggestion(sets)).toBe('tiring');
    expect(breakSuggestion(sets, { momentum: { tiredDrop: 0.9, setsBeforeBreak: 5 } })).toBeUndefined();
    expect(momentsAfterSet(sets.slice(0, 2), {}, { momentum: { setsBeforeBreak: 2 } }).at(-1)).toEqual({
      kind: 'good place to stop',
      why: 'sets done',
    });
    expect(streak(['2028-03-01', '2028-03-03'], '2028-03-03', { momentum: { restDaysPerWeek: 0 } }).days).toBe(1);
    expect(dailyGoalSets(14, { momentum: { daysPerGoalStep: 7, minDailyGoalSets: 2 } })).toBe(4);

    // Level Test (starts at level 2; right at 2 advances to 3)
    const qs = [
      { id: 'q1', concept: 'c1', level: 2 as const },
      { id: 'q2', concept: 'c1', level: 3 as const },
    ];
    const at = [{ questionId: 'q1', right: true }, { questionId: 'q2', right: false }];
    const est95 = estimateLevel(qs, at)[0]!.descriptiveRange!;
    const estWider = estimateLevel(qs, at, { levelTest: { confidenceZ: 3 } })[0]!.descriptiveRange!;
    expect(estWider.lower).toBeLessThan(est95.lower);
    expect(estWider.upper).toBeGreaterThan(est95.upper);
  });

  it('threads pretest overrides and leaves default runCohort accuracy output bit-for-bit identical', () => {
    const topics: PretestTopic[] = [
      { id: 't1', title: 'T1', href: '/t1' },
      { id: 't2', title: 'T2', href: '/t2' },
    ];
    const pool: PretestItem[] = [];
    for (const t of ['t1', 't2']) {
      for (const level of ['understand', 'apply'] as const) {
        for (let i = 1; i <= 3; i++) {
          pool.push({ id: `${t}-${level}-${i}`, topic: t, lesson: `${t}-l1`, level, options: 6 });
        }
      }
    }

    expect(availability(topics, pool, { pretest: { itemsPerLevel: 3, maxTopics: 1 } }).questions).toBe(6);
    expect(testableTopics(topics, pool, { byLevel: { apply: { pretest: { itemsPerLevel: 4 } } } })).toEqual([]);
    const plan = buildPlan(topics, pool, 'seed-1', undefined, { pretest: { itemsPerLevel: 3 } });
    expect(plan.questions).toHaveLength(12);

    expect(
      topicVerdict(
        [
          { level: 'understand', asked: 2, right: 1 },
          { level: 'apply', asked: 2, right: 2 },
        ],
        { pretest: { itemsPerLevel: 2 }, byLevel: { understand: { pretest: { maxMisses: 1 } } } },
      ),
    ).toBe('solid');
    expect(
      topicVerdict(
        [
          { level: 'understand', asked: 2, right: 2 },
          { level: 'apply', asked: 2, right: 1 },
        ],
        { pretest: { itemsPerLevel: 2 }, byLevel: { understand: { pretest: { maxMisses: 1 } }, apply: { pretest: { maxMisses: 0 } } } },
      ),
    ).toBe('learn');

    const answers = Object.fromEntries(plan.questions.map((q) => [q.id, true]));
    answers['t1-understand-1'] = false;
    expect(scorePlan(topics, plan, answers, { pretest: { itemsPerLevel: 3, maxMisses: 1 } })[0]!.verdict).toBe('solid');

    const evs = eventsFor(plan, answers, clockAt('2028-04-01'), 'med', 'm1', {
      pretest: { maxOptions: 5 },
      byItem: { 't1-understand-1': { pretest: { maxOptions: 6 } } },
    });
    expect(evs.find((e) => e.item === 't1-understand-1')?.options).toBe(6);
    expect(evs.find((e) => e.item !== 't1-understand-1')?.options).toBe(5);

    const baseline = runCohort({ seeds: 5 });
    const explicitDefault = runCohort({ seeds: 5 }, DEFAULT_ENGINE_SETTINGS);
    expect(explicitDefault).toEqual(baseline);

    const relaxed = runCohort({ seeds: 5 }, { pretest: { maxMisses: 2 } });
    expect(relaxed.overall.questions).toBe(baseline.overall.questions);
    expect(relaxed.overall.falseSolid.n).toBeGreaterThanOrEqual(baseline.overall.falseSolid.n);
  });

  it('threads lesson-level pretest overrides (pretest.ts) without changing defaults', () => {
    expect(PRETEST_PER_LESSON).toBe(2);
    expect(PRETEST_MAX_QUESTIONS).toBe(MAX_PRETEST_ASKED);
    expect(MASTERY_MIN_ASKED).toBe(2);

    expect(pretestStatus(2, 2)).toBe('mastered');
    expect(pretestStatus(2, 2, { lessonPretest: { minAskedForMastery: 3 } })).toBe('not-tested');

    const pools = [
      { lesson: 'm01-l01', questionIds: ['q1', 'q2', 'q3', 'q4'] },
      { lesson: 'm01-l02', questionIds: ['q5', 'q6', 'q7', 'q8'] },
    ];
    expect(selectPretest(pools, () => 0)).toHaveLength(2);
    expect(selectPretest(pools, () => 0, undefined, undefined, { lessonPretest: { perLesson: 3 } }).map((d) => d.questionIds.length)).toEqual([3, 3]);
    expect(selectPretest(pools, () => 0, undefined, undefined, { lessonPretest: { maxQuestions: 2 } })).toHaveLength(1);

    const draws = [{ lesson: 'm01-l01', questionIds: ['q1', 'q2'] }];
    expect(scorePretest(['m01-l01'], draws, new Set(['q1', 'q2']))[0]!.status).toBe('mastered');
    expect(
      scorePretest(['m01-l01'], draws, new Set(['q1', 'q2']), { lessonPretest: { minAskedForMastery: 3 } })[0]!.status,
    ).toBe('not-tested');

    const record = {
      version: 1 as const,
      events: [],
      pretests: [{ lesson: 'm01-l01', asked: 2, right: 2, day: '2028-04-01' }],
    };
    expect(savedStatuses(record, ['m01-l01']).get('m01-l01')).toBe('mastered');
    expect(
      savedStatuses(record, ['m01-l01'], { lessonPretest: { minAskedForMastery: 3 } }).get('m01-l01'),
    ).toBe('not-tested');
  });
});
