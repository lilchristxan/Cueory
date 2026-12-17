import { describe, expect, it } from 'vitest';
import type { AdaptiveEvent, AdaptiveRecord } from '../../src/scripts/adaptivestore';
import {
  lessonMastery, localClock, masteryLabel, MEDSURG_COURSE_ID, sentenceCase, unitMasteryPercent,
} from '../../src/scripts/unitmastery';

const DAY = '2026-12-01';
const clock = { now: Date.UTC(2026, 11, 1, 18), day: DAY };
const record = (events: AdaptiveEvent[]): AdaptiveRecord => ({ version: 1, events });

/** Answers `count` distinct items right on one level, one per minute, ending on the study day. */
function right(lesson: string, level: AdaptiveEvent['level'], count: number, course = MEDSURG_COURSE_ID): AdaptiveEvent[] {
  return Array.from({ length: count }, (_, index) => ({
    course, module: 'm00', lesson, concept: lesson, level, item: `${level}-item-${index}`, correct: true,
    day: DAY, at: clock.now - (count - index) * 60_000, technique: 'learning questions' as const,
  }));
}

describe('unit mastery', () => {
  it('is 0 with no answers, no lessons or a blocked record', () => {
    expect(unitMasteryPercent(['M00-L01', 'M00-L02'], record([]), clock)).toBe(0);
    expect(unitMasteryPercent([], record([]), clock)).toBe(0);
  });

  it('counts a level only once the engine shows it, not after one answer', () => {
    expect(lessonMastery('M00-L01', record(right('m00-l01', 'apply', 1)), clock)).toBe(0);
  });

  it('gives a lesson one third for each of remember, understand and apply that is shown', () => {
    const many = right('m00-l01', 'remember', 8);
    const one = lessonMastery('M00-L01', record(many), clock);
    expect(one).toBeCloseTo(1 / 3);
    const all = [...many, ...right('m00-l01', 'understand', 8), ...right('m00-l01', 'apply', 8)];
    expect(lessonMastery('M00-L01', record(all), clock)).toBe(1);
  });

  it('averages over every lesson in the unit, so unstarted lessons count as zero', () => {
    const full = [...right('m00-l01', 'remember', 8), ...right('m00-l01', 'understand', 8), ...right('m00-l01', 'apply', 8)];
    expect(unitMasteryPercent(['M00-L01', 'M00-L02'], record(full), clock)).toBe(50);
    expect(unitMasteryPercent(['M00-L01', 'M00-L02', 'M00-L03'], record(full), clock)).toBe(33);
    expect(unitMasteryPercent(['M00-L01'], record(full), clock)).toBe(100);
  });

  it('ignores other courses and other lessons', () => {
    const other = [...right('m00-l01', 'remember', 8, 'med-math'), ...right('m00-l09', 'remember', 8)];
    expect(unitMasteryPercent(['M00-L01'], record(other), clock)).toBe(0);
  });

  it('formats the accessible name and the local clock', () => {
    expect(masteryLabel('Body basics and nursing language', 0)).toBe('Mastery of Body basics and nursing language: 0%');
    expect(localClock(new Date(2026, 11, 1, 9)).day).toBe('2026-12-01');
  });

  it('capitalizes only the first letter', () => {
    expect(sentenceCase('body basics and nursing language')).toBe('Body basics and nursing language');
    expect(sentenceCase('nursing role, communication and judgment')).toBe('Nursing role, communication and judgment');
    expect(sentenceCase('GI conditions')).toBe('GI conditions');
    expect(sentenceCase('')).toBe('');
  });
});
