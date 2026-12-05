import { DAY_MS, dayNumber, type StudyClock } from './calendar';
import {
  DEFAULT_ENGINE_SETTINGS,
  resolveScopedParams,
  type EngineSettingsInput,
  type SettingsScope,
} from './engine-settings';

export const RECALL_TARGET = DEFAULT_ENGINE_SETTINGS.memory.recallTarget;

export interface CardMemory {
  lastAt: number;
  lastDay: string;
  lastCorrect: boolean;
  halfLifeDays: number;
  spacedSuccesses: number;
}

export interface ConceptEvidence {
  right: number;
  wrong: number;
  lastCorrect: boolean;
  lastDay: string;
}

export function predictedRecall(memory: CardMemory, clock: StudyClock): number {
  // Math.exp, not `2 **`: V8's power function gives different last digits in Node 22 and Node 24, and a card sitting on
  // a threshold must not change status with the Node version (the seeded simulation depends on it).
  return Math.exp(-Math.LN2 * (Math.max(0, clock.now - memory.lastAt) / DAY_MS / memory.halfLifeDays));
}

export function recordAnswer(
  previous: CardMemory | undefined,
  correct: boolean,
  clock: StudyClock,
  settings?: EngineSettingsInput,
  scope?: SettingsScope,
): CardMemory {
  const m = resolveScopedParams(settings, scope?.level, scope?.itemId).memory;
  const today = dayNumber(clock.day);
  const lastDay = previous ? dayNumber(previous.lastDay) : undefined;
  if (
    !Number.isFinite(clock.now) ||
    (previous && clock.now < previous.lastAt) ||
    (lastDay !== undefined && today < lastDay)
  ) {
    throw new RangeError('An answer needs a valid clock in chronological order.');
  }
  const spaced = lastDay !== undefined && today > lastDay;
  const strength = previous?.halfLifeDays ?? m.initialHalfLifeDays;
  return {
    lastAt: clock.now,
    lastDay: clock.day,
    lastCorrect: correct,
    halfLifeDays: correct
      ? Math.min(m.maxHalfLifeDays, spaced ? strength * m.spacedGrowthFactor : strength)
      : Math.max(m.minHalfLifeDays, strength * m.missHalfLifeFactor),
    spacedSuccesses: correct ? Math.min(m.masterySpacedSuccesses, (previous?.spacedSuccesses ?? 0) + Number(spaced)) : 0,
  };
}

export function recordConceptAnswer(
  previous: ConceptEvidence | undefined,
  correct: boolean,
  clock: StudyClock,
): ConceptEvidence {
  const today = dayNumber(clock.day);
  if (previous && today < dayNumber(previous.lastDay)) {
    throw new RangeError('Concept answers must be in calendar order.');
  }
  return {
    right: (previous?.right ?? 0) + Number(correct),
    wrong: (previous?.wrong ?? 0) + Number(!correct),
    lastCorrect: correct,
    lastDay: clock.day,
  };
}

export function cardMastered(
  memory: CardMemory,
  clock: StudyClock,
  settings?: EngineSettingsInput,
  scope?: SettingsScope,
): boolean {
  const m = resolveScopedParams(settings, scope?.level, scope?.itemId).memory;
  return memory.spacedSuccesses >= m.masterySpacedSuccesses && predictedRecall(memory, clock) >= m.recallTarget;
}

/** The map is keyed by card ID, so one practiced card can never count twice. */
export function conceptMastered(
  memories: ReadonlyMap<string, CardMemory>,
  clock: StudyClock,
  settings?: EngineSettingsInput,
  scope?: SettingsScope,
): boolean {
  const m = resolveScopedParams(settings, scope?.level, scope?.itemId).memory;
  if (memories.size < m.conceptMasteredMinCards) return false;
  for (const [cardId, memory] of memories) {
    const itemScope = settings !== undefined ? (scope?.itemId !== undefined ? scope : { ...scope, itemId: cardId }) : undefined;
    if (!cardMastered(memory, clock, settings, itemScope)) return false;
  }
  return true;
}
