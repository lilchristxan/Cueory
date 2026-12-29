import { describe, expect, it } from 'vitest';
import { answer, startSession, summaryInWords, type ReviewSessionCard } from '../../src/islands/reviewsession';
import type { Review } from '../../src/islands/review';

const card: ReviewSessionCard = { id: 'c1', front: 'Capital of France', back: 'Paris' };
const levelThreeHistory: Review[] = [
  { day: '2026-10-20', result: 'knew' },
  { day: '2026-10-21', result: 'knew' },
  { day: '2026-11-01', result: 'knew' },
];

describe('review summary dates match the due queue (#1466)', () => {
  it('says today on the shortened exam due day when an unfinished session has the card due', () => {
    const state = startSession([card], { c1: levelThreeHistory }, '2026-11-09', '2026-11-10');
    expect(state.queue).toEqual(['c1']);
    expect(summaryInWords(state)).toBe('You reviewed 0 cards: 0 you knew, 0 come back tomorrow. Next review: today.');
  });

  it('says 1 day ago on exam day when an unfinished session still has the overdue card due', () => {
    const state = startSession([card], { c1: levelThreeHistory }, '2026-11-10', '2026-11-10');
    expect(state.queue).toEqual(['c1']);
    expect(summaryInWords(state)).toBe('You reviewed 0 cards: 0 you knew, 0 come back tomorrow. Next review: 1 day ago.');
  });

  it('keeps an explicit imminent exam-date override aligned with the due queue', () => {
    const state = startSession([card], { c1: levelThreeHistory }, '2026-11-09');
    expect(state.queue).toEqual([]);
    expect(summaryInWords(state, '2026-11-10')).toBe('Nothing to review today. Next review: today.');
  });

  it('ignores a past exam-date override and keeps the unshortened due date', () => {
    const state = startSession([card], { c1: levelThreeHistory }, '2026-11-09', '2026-11-10');
    expect(summaryInWords(state, '2026-11-08')).toBe('You reviewed 0 cards: 0 you knew, 0 come back tomorrow. Next review: in 6 days.');
  });

  it('schedules a completed session card for tomorrow when answered right before the exam', () => {
    const started = startSession([card], { c1: levelThreeHistory }, '2026-11-09', '2026-11-10');
    const done = answer(started, 'knew');
    expect(summaryInWords(done)).toBe('You reviewed 1 card: 1 you knew, 0 come back tomorrow. Next review: tomorrow.');
  });
});
