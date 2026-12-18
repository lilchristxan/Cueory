import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  PROFILE_SIGNIN_REDIRECT,
  countdownParts,
  courseMasterySummary,
  profileDisplayName,
  profileInitial,
  profileNumbers,
  ringDash,
  studyDaysBoard,
} from '../../src/islands/profile';
import { emptyProgress } from '../../src/scripts/progress';

describe('profile identity helpers', () => {
  it('uses trimmed display name and lowercase initial, falling back to email', () => {
    expect(profileDisplayName('  Christian  ', 'c@example.com')).toBe('Christian');
    expect(profileInitial('Christian', 'c@example.com')).toBe('c');
    expect(profileDisplayName('  ', 'alex@example.com')).toBe('alex');
    expect(profileInitial(null, 'Alex@example.com')).toBe('a');
    expect(PROFILE_SIGNIN_REDIRECT).toBe('/signin?next=%2Fprofile');
  });
});

describe('30-minute study days board', () => {
  it('returns 30 cells with the last cell marked as today and empty state 0 of 30', () => {
    const board = studyDaysBoard([], '2026-12-06');
    expect(board.cells).toHaveLength(30);
    expect(board.cells[29]?.isToday).toBe(true);
    expect(board.cells.filter((c) => c.isToday)).toHaveLength(1);
    expect(board.activeCount).toBe(0);
    expect(board.countLabel).toBe('0 of the last 30 days');
    expect(board.ariaLabel).toBe('0 of the last 30 days with 30 minutes of study');
  });

  it('marks only days within the last 30 days up to today', () => {
    const board = studyDaysBoard(['2026-12-06', '2026-12-01', '2025-01-01'], '2026-12-06');
    expect(board.activeCount).toBe(2);
    expect(board.cells[29]?.active).toBe(true);
    expect(board.cells[24]?.active).toBe(true);
  });
});

describe('countdownParts', () => {
  it('shows the empty state when no exam date is saved', () => {
    expect(countdownParts(null, Date.now())).toEqual({
      hasDate: false,
      statusText: 'no date yet',
      days: '–',
      hours: '–',
      minutes: '–',
    });
    expect(countdownParts('not-a-date', Date.now()).hasDate).toBe(false);
  });

  it('computes days, hours, and minutes until the exam date and clamps past dates to 0', () => {
    const now = new Date(2026, 11, 1, 10, 15, 0, 0).getTime(); // Dec 1 2026 10:15
    const future = countdownParts('2026-12-04', now);
    expect(future.hasDate).toBe(true);
    expect(future.days).toBe('2');
    expect(future.hours).toBe('13');
    expect(future.minutes).toBe('45');

    const past = countdownParts('2026-11-30', now);
    expect(past.days).toBe('0');
    expect(past.hours).toBe('0');
    expect(past.minutes).toBe('0');
  });
});

describe('course mastery and counters', () => {
  it('uses real course label and 0% empty rings', () => {
    expect(courseMasterySummary(undefined).courseLabel).toBe('Fundamentals');
    expect(courseMasterySummary('med-surg-1').courseLabel).toBe('Med-Surg I');
    expect(ringDash(0, 70)).toBe('0.01 1000');
    const half = ringDash(50, 70).split(' ').map(Number);
    expect(half[0]).toBeCloseTo(Math.PI * 70, 1);
  });

  it('derives the 4 counters from existing progress and game stats', () => {
    const progress = {
      ...emptyProgress(),
      decks: {
        'deck-a': { know: ['c1', 'c2'], learning: ['c3'], starred: [] },
      },
    };
    const decks = [{ id: 'deck-a', title: 'Deck A', cardIds: ['c1', 'c2', 'c3', 'c4'] }];
    const stats = [
      { game: 'vialo' as const, day: '2026-12-05', solved: true, tries: 3 },
      { game: 'vialo' as const, day: '2026-12-06', solved: true, tries: 2 },
    ];
    expect(profileNumbers(progress, decks, stats, '2026-12-06')).toEqual({
      dayStreak: 2,
      cardsKnown: 2,
      bestStreak: 2,
      gamesPlayed: 2,
    });
  });

  it('uses tokens only in profile.css and no inline styles on the page', () => {
    const css = readFileSync(new URL('../../src/styles/profile.css', import.meta.url), 'utf8');
    const astro = readFileSync(new URL('../../src/pages/profile.astro', import.meta.url), 'utf8');
    const tsx = readFileSync(new URL('../../src/islands/ProfilePage.tsx', import.meta.url), 'utf8');
    expect(css).not.toMatch(/#[0-9a-f]{3,8}\b/i);
    expect(css).toContain('repeat(2, minmax(0, 1fr))');
    expect(css).toContain('repeat(4, minmax(0, 1fr))');
    expect(astro).not.toMatch(/\bstyle=/i);
    expect(tsx).not.toMatch(/\bstyle=/i);
  });
});
