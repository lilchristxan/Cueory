import { calendarDay, dayNumber, type StudyClock } from './calendar';
import { resolveScopedParams, type EngineSettingsInput, type SettingsScope } from './engine-settings';
import type { CardMemory } from './memory';

/** Anchor the interval to the last answer, so opening a session cannot postpone a card. */
export function reviewDue(
  memory: CardMemory,
  clock: StudyClock,
  examDay?: string,
  settings?: EngineSettingsInput,
  scope?: SettingsScope,
): string {
  const s = resolveScopedParams(settings, scope?.level, scope?.itemId);
  const last = dayNumber(memory.lastDay);
  const today = dayNumber(clock.day);
  if (today < last) throw new RangeError('Today cannot precede the last answer.');
  // A lapse clears spaced successes even when a familiar card still has a long half-life.
  // Open up the interval again as the student recalls it on separate days.
  let interval = s.scheduler.minIntervalDays;
  if (memory.lastCorrect && memory.spacedSuccesses > 0) {
    const cap = memory.spacedSuccesses === 1 ? s.scheduler.firstRecoveryCapDays : s.scheduler.maxIntervalDays;
    interval = Math.min(
      cap,
      Math.max(s.scheduler.minIntervalDays, Math.ceil(-Math.log2(s.memory.recallTarget) * memory.halfLifeDays)),
    );
  }
  const normalDue = last + interval;
  const exam = examDay === undefined ? undefined : dayNumber(examDay);
  if (exam === undefined || exam < today || exam <= last + s.scheduler.examLeadDays) return calendarDay(normalDue);
  return calendarDay(Math.min(normalDue, exam - s.scheduler.examLeadDays));
}
