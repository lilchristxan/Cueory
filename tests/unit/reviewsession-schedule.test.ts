import { describe, expect, it } from 'vitest';
import { dueOn, nextReview, scheduledReview, type Review } from '../../src/islands/review';
import { answer, startSession, summaryInWords } from '../../src/islands/reviewsession';

const card = { id: 'colors', front: 'Name a color', back: 'Blue' };
const history: Review[] = ['2026-10-20', '2026-10-21', '2026-11-01'].map((day) => ({ day, result: 'knew' }));
const histories = { [card.id]: history };
const exam = '2026-11-10';

describe('review summary schedule', () => {
  it.each([
    ['2026-11-08', [], 'tomorrow'],
    ['2026-11-09', [card.id], 'today'],
    ['2026-11-10', [card.id], '1 day ago'],
    ['2026-11-11', [], 'in 4 days'],
  ] as const)('agrees with the due queue on %s', (today, queue, words) => {
    const state = startSession([card], histories, today, exam);
    expect(state.queue).toEqual(queue);
    expect(summaryInWords(state).toLowerCase()).toContain(`next review: ${words}.`);
  });

  it('uses the same exam override for a lookup without changing the stored history', () => {
    const state = startSession([card], histories, '2026-11-10');
    expect(summaryInWords(state).toLowerCase()).toContain('next review: in 5 days.');
    expect(summaryInWords(state, exam).toLowerCase()).toContain('next review: 1 day ago.');
    expect(summaryInWords(state, '2026-11-08').toLowerCase()).toContain('next review: in 5 days.');
    expect(state.histories).toEqual(histories);
  });

  it('schedules a newly answered card from the new answer, not the old one', () => {
    const state = startSession([card], histories, '2026-11-10', exam);
    const completed = answer(state, 'missed');
    expect(summaryInWords(completed).toLowerCase()).toContain('next review: tomorrow.');
    expect(dueOn([{ id: card.id, history: completed.histories[card.id]! }], state.today, exam)).toEqual([]);
  });

  it('keeps scheduling a new review distinct from looking up an existing one', () => {
    expect(nextReview(history, exam, '2026-11-09')).toBe('2026-11-10');
    expect(scheduledReview(history, '2026-11-09', exam)).toBe('2026-11-09');
    expect(scheduledReview([], '2026-11-09', exam)).toBeUndefined();
    expect(() => scheduledReview([], '2026-02-30')).toThrow('real calendar day');
    expect(() => scheduledReview([], '2026-11-09', '2026-11-31')).toThrow('real calendar day');
    expect(() => scheduledReview(history, '2026-10-31', exam)).toThrow('before the last review');
  });
});
