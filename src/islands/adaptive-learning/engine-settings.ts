import type { Technique, ThinkingLevel } from './module-tags';

export const ANSWER_SOURCES = ['diagnostic', 'practice exam'] as const;
export type AnswerSource = (typeof ANSWER_SOURCES)[number];

/** Numeric tuning parameters for the adaptive engine, pre-test, momentum and level-test summary. */
export interface EngineParams {
  evidence: {
    /** Consecutive direct right answers required at the end to reach "sufficient". */
    shownAfter: number;
    /** Maximum direct answer records kept per concept and level. */
    recentWindow: number;
    /** Maximum transferred-credit records kept per concept and level. */
    transferWindow: number;
    /** Lower bound of the belief required for "sufficient". */
    sufficientLowerBound: number;
    /** Percentile used for the credible lower bound (0.1 = 10th percentile). */
    lowerBoundPercentile: number;
    /** Minimum weighted direct evidence required for "sufficient". */
    sufficientEvidence: number;
    /** Lower bound of the belief required for "strong". */
    strongLowerBound: number;
    /** Posterior mean below which a non-sufficient level is "gap" rather than "developing". */
    gapBelowMean: number;
    /** Beta prior right pseudo-count. */
    priorAlpha: number;
    /** Beta prior miss pseudo-count. */
    priorBeta: number;
    /** Share of a higher-level right answer's weight transferred down to each lower level. */
    transferShare: number;
    /** Floating-point comparison tolerance when checking weighted evidence sums and bounds. */
    weightTolerance: number;
  };
  weights: {
    /** Base points per answer by study technique. */
    byTechnique: Readonly<Record<Technique, number>>;
    /** Base points per answer when recorded as part of a diagnostic or practice exam. */
    bySource: Readonly<Record<AnswerSource, number>>;
    /** Fallback weight when neither source nor technique is supplied. */
    defaultWeight: number;
    /** Share of weight kept when a right answer used a cue (hint). */
    cueShare: number;
  };
  guess: {
    /** Option count assumed on recognition items when the item does not specify one. */
    defaultOptions: number;
    /** Reference option count whose guess scaling factor is 1. */
    referenceOptions: number;
    /** Minimum option count clamped in recognition guess scaling. */
    minOptions: number;
    /** Ceiling on the guess multiplier so extra options above the reference do not count extra. */
    maxMultiplier: number;
  };
  slips: {
    /** Consecutive direct right answers right before a miss for that miss to count as a slip. */
    runLength: number;
    /** Share of a normal miss counted in the belief when the miss is a slip. */
    missShare: number;
  };
  memory: {
    /** Predicted recall threshold used for mastery and due-date calculation. */
    recallTarget: number;
    /** Starting half-life in days on a card's first answer. */
    initialHalfLifeDays: number;
    /** Minimum half-life in days after misses. */
    minHalfLifeDays: number;
    /** Maximum half-life in days after repeated spaced reviews. */
    maxHalfLifeDays: number;
    /** Factor multiplying half-life on a spaced correct review on a later calendar day. */
    spacedGrowthFactor: number;
    /** Factor multiplying half-life on a miss (0.5 halves the half-life). */
    missHalfLifeFactor: number;
    /** Spaced successes on separate days required for card mastery. */
    masterySpacedSuccesses: number;
    /** Distinct mastered cards required for concept mastery. */
    conceptMasteredMinCards: number;
  };
  scheduler: {
    /** Minimum review interval in days. */
    minIntervalDays: number;
    /** Maximum review interval in days on the first spaced recovery after introduction or a miss. */
    firstRecoveryCapDays: number;
    /** Maximum review interval in days once recovered (at least two spaced successes). */
    maxIntervalDays: number;
    /** Minimum lead days before an exam date when pulling long intervals forward. */
    examLeadDays: number;
  };
  fading: {
    /** Share of a level's cards that must be overdue before the level drops status. */
    fadeShare: number;
    /** Grace period in days past reviewDue before a card counts as overdue. */
    overdueGraceDays: number;
    /** Number of status steps lowered when a level's cards have faded (never below "gap"). */
    dropStatuses: number;
  };
  sequencing: {
    /** Maximum consecutive steps from the same concept while another concept needs work. */
    sameConceptRun: number;
    /** Maximum consecutive steps with the same technique when another fits. */
    sameTechniqueRun: number;
  };
  selector: {
    /** Maximum selections allowed per practice session. */
    sessionLimit: number;
    /** Smoothing prior right count for weak-concept ranking. */
    weakPriorRight: number;
    /** Smoothing prior wrong count for weak-concept ranking. */
    weakPriorWrong: number;
    /** Preferred numeric difficulty level when a concept has no explicit preference. */
    defaultPreferredLevel: 1 | 2 | 3;
  };
  pretest: {
    /** Questions asked per topic at each pre-test thinking level. */
    itemsPerLevel: number;
    /** Minimum testable topics required to offer a pre-test. */
    minTopics: number;
    /** Maximum topics included in a single pre-test sitting. */
    maxTopics: number;
    /** Maximum misses allowed on a tested topic for it to still be marked "solid". */
    maxMisses: number;
    /** Minimum option count clamped when saving pre-test events. */
    minOptions: number;
    /** Maximum option count clamped when saving pre-test events. */
    maxOptions: number;
  };
  momentum: {
    /** Number of answered items in one study set. */
    setSize: number;
    /** Completed sets before suggesting a break (also caps the daily goal). */
    setsBeforeBreak: number;
    /** Minimum recent completed sets required to detect a sliding/tiring trend. */
    minSetsForTiredness: number;
    /** Accuracy drop across the recent tiredness window that triggers a break suggestion. */
    tiredDrop: number;
    /** Rest days forgiven inside each rolling streak window. */
    restDaysPerWeek: number;
    /** Rolling window length in days for forgiving rest days. */
    streakWindowDays: number;
    /** Maximum calendar days back scanned when counting a streak. */
    maxStreakScanDays: number;
    /** Streak days required to raise the daily goal by one set. */
    daysPerGoalStep: number;
    /** Starting daily goal in sets. */
    minDailyGoalSets: number;
  };
  levelTest: {
    /** Normal z-score used for Wilson's descriptive interval in level-test estimates. */
    confidenceZ: number;
  };
  lessonPretest: {
    /** Questions drawn per lesson in lesson-level unit pre-tests (`pretest.ts`). */
    perLesson: number;
    /** Maximum total questions drawn in a single lesson-level pre-test sitting. */
    maxQuestions: number;
    /** Minimum asked questions required for a lesson to qualify as "mastered" (all right). */
    minAskedForMastery: number;
  };
}

export type DeepPartial<T> = {
  [K in keyof T]?: T[K] extends object ? DeepPartial<T[K]> : T[K];
};

export type EngineOverride = DeepPartial<EngineParams>;

export interface EngineSettings extends EngineParams {
  /** Optional parameter overrides applied to specific thinking levels. */
  byLevel: Readonly<Partial<Record<ThinkingLevel, EngineOverride>>>;
  /** Optional parameter overrides applied to specific item ids. */
  byItem: Readonly<Record<string, EngineOverride>>;
}

export type EngineSettingsInput = DeepPartial<EngineSettings>;

export interface SettingsScope {
  level?: ThinkingLevel;
  itemId?: string;
}

function deepFreeze<T>(value: T): T {
  if (value && typeof value === 'object') {
    Object.freeze(value);
    for (const entry of Object.values(value)) deepFreeze(entry);
  }
  return value;
}

/**
 * Today's default settings for the adaptive engine and pre-test. Every fixed number lives here so tuning or running
 * counterfactuals never requires editing engine formulas.
 */
export const DEFAULT_ENGINE_SETTINGS: EngineSettings = deepFreeze({
  evidence: {
    shownAfter: 2,
    recentWindow: 20,
    transferWindow: 6,
    sufficientLowerBound: 0.7,
    lowerBoundPercentile: 0.1,
    sufficientEvidence: 3,
    strongLowerBound: 0.8,
    gapBelowMean: 0.5,
    priorAlpha: 1,
    priorBeta: 1,
    transferShare: 0.5,
    weightTolerance: 1e-9,
  },
  weights: {
    byTechnique: {
      flashcards: 0.5,
      'label it': 0.75,
      'fill in the blank': 0.75,
      matching: 0.5,
      'learning questions': 1,
      'case questions': 1.25,
    },
    bySource: {
      diagnostic: 1,
      'practice exam': 1.25,
    },
    defaultWeight: 1,
    cueShare: 0.5,
  },
  guess: {
    defaultOptions: 4,
    referenceOptions: 4,
    minOptions: 2,
    maxMultiplier: 1,
  },
  slips: {
    runLength: 4,
    missShare: 0.5,
  },
  memory: {
    recallTarget: 0.8,
    initialHalfLifeDays: 3,
    minHalfLifeDays: 1,
    maxHalfLifeDays: 120,
    spacedGrowthFactor: 1.6,
    missHalfLifeFactor: 0.5,
    masterySpacedSuccesses: 2,
    conceptMasteredMinCards: 2,
  },
  scheduler: {
    minIntervalDays: 1,
    firstRecoveryCapDays: 3,
    maxIntervalDays: 14,
    examLeadDays: 1,
  },
  fading: {
    fadeShare: 1,
    overdueGraceDays: 0,
    dropStatuses: 1,
  },
  sequencing: {
    sameConceptRun: 2,
    sameTechniqueRun: 2,
  },
  selector: {
    sessionLimit: 20,
    weakPriorRight: 1,
    weakPriorWrong: 1,
    defaultPreferredLevel: 2,
  },
  pretest: {
    itemsPerLevel: 2,
    minTopics: 2,
    maxTopics: 6,
    maxMisses: 0,
    minOptions: 2,
    maxOptions: 8,
  },
  momentum: {
    setSize: 5,
    setsBeforeBreak: 4,
    minSetsForTiredness: 3,
    tiredDrop: 0.2,
    restDaysPerWeek: 2,
    streakWindowDays: 7,
    maxStreakScanDays: 3650,
    daysPerGoalStep: 7,
    minDailyGoalSets: 1,
  },
  levelTest: {
    confidenceZ: 1.96,
  },
  lessonPretest: {
    perLesson: 2,
    maxQuestions: 20,
    minAskedForMastery: 2,
  },
  byLevel: {},
  byItem: {},
});

function mergeFlat<T extends object>(base: T, patch: DeepPartial<T> | undefined): T {
  if (!patch) return base;
  const out = { ...base };
  for (const field of Object.keys(base) as (keyof T)[]) {
    if (!Object.hasOwn(patch, field)) continue;
    const value = patch[field];
    if (value !== undefined) out[field] = value as T[keyof T];
  }
  return out;
}

function mergeWeights(base: EngineParams['weights'], patch: EngineOverride['weights']): EngineParams['weights'] {
  if (!patch) return base;
  return {
    byTechnique: mergeFlat(base.byTechnique, patch.byTechnique),
    bySource: mergeFlat(base.bySource, patch.bySource),
    defaultWeight: patch.defaultWeight !== undefined ? patch.defaultWeight : base.defaultWeight,
    cueShare: patch.cueShare !== undefined ? patch.cueShare : base.cueShare,
  };
}

function applyOverride(base: EngineParams, patch: EngineOverride | undefined): EngineParams {
  if (!patch) return base;
  return {
    evidence: mergeFlat(base.evidence, patch.evidence),
    weights: mergeWeights(base.weights, patch.weights),
    guess: mergeFlat(base.guess, patch.guess),
    slips: mergeFlat(base.slips, patch.slips),
    memory: mergeFlat(base.memory, patch.memory),
    scheduler: mergeFlat(base.scheduler, patch.scheduler),
    fading: mergeFlat(base.fading, patch.fading),
    sequencing: mergeFlat(base.sequencing, patch.sequencing),
    selector: mergeFlat(base.selector, patch.selector),
    pretest: mergeFlat(base.pretest, patch.pretest),
    momentum: mergeFlat(base.momentum, patch.momentum),
    levelTest: mergeFlat(base.levelTest, patch.levelTest),
    lessonPretest: mergeFlat(base.lessonPretest, patch.lessonPretest),
  };
}

function ownEntry<T>(map: Readonly<Record<string, T>> | undefined, id: string | undefined): T | undefined {
  return id !== undefined && map && Object.hasOwn(map, id) ? map[id] : undefined;
}

const HAS_DEFAULT_SCOPED =
  Object.keys(DEFAULT_ENGINE_SETTINGS.byLevel).length > 0 || Object.keys(DEFAULT_ENGINE_SETTINGS.byItem).length > 0;

/**
 * Resolves effective engine parameters in precedence order:
 * defaults -> top-level overrides -> per-thinking-level overrides -> per-item-id overrides.
 */
export function resolveEngineSettings(input?: EngineSettingsInput, scope?: SettingsScope): EngineParams {
  const level = scope?.level;
  const itemId = scope?.itemId;
  const defLevel = ownEntry(DEFAULT_ENGINE_SETTINGS.byLevel, level);
  const defItem = ownEntry(DEFAULT_ENGINE_SETTINGS.byItem, itemId);
  if (!input) {
    if (!defLevel && !defItem) return DEFAULT_ENGINE_SETTINGS;
    return applyOverride(applyOverride(DEFAULT_ENGINE_SETTINGS, defLevel), defItem);
  }
  let resolved = applyOverride(DEFAULT_ENGINE_SETTINGS, input);
  resolved = applyOverride(resolved, defLevel);
  resolved = applyOverride(resolved, ownEntry(input.byLevel, level));
  resolved = applyOverride(resolved, defItem);
  resolved = applyOverride(resolved, ownEntry(input.byItem, itemId));
  return resolved;
}

/** Zero-allocation wrapper when defaults have no scoped overrides and no custom input is given. */
export function resolveScopedParams(
  input: EngineSettingsInput | undefined,
  level?: ThinkingLevel,
  itemId?: string,
): EngineParams {
  if (!input && !HAS_DEFAULT_SCOPED) return DEFAULT_ENGINE_SETTINGS;
  return resolveEngineSettings(input, level !== undefined || itemId !== undefined ? { level, itemId } : undefined);
}

/** True when an override map defines a specific field for a given level or item id. */
export function hasScopedOverride<S extends keyof EngineOverride, F extends keyof NonNullable<EngineOverride[S]>>(
  input: EngineSettingsInput | undefined,
  kind: 'byLevel' | 'byItem',
  id: string | undefined,
  section: S,
  field: F,
): boolean {
  const defSection = ownEntry(DEFAULT_ENGINE_SETTINGS[kind], id)?.[section] as Record<PropertyKey, unknown> | undefined;
  const customSection = ownEntry(input?.[kind], id)?.[section] as Record<PropertyKey, unknown> | undefined;
  return defSection?.[field] !== undefined || customSection?.[field] !== undefined;
}
