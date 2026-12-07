import { examDateWords, isExamDate, type Progress } from '../scripts/progress';
import type { GameStats } from './gamestats';
import { hubTotals } from './playhub';
import { progressView, type DeckDefinition } from './progressview';

export const PROFILE_SIGNIN_REDIRECT = '/signin?next=%2Fprofile';

const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
const visibleChar = /[\p{L}\p{N}\p{Extended_Pictographic}\p{Regional_Indicator}]/u;

/** Lowercase display name from the student's profile, falling back to email local-part if blank. */
export function profileDisplayName(displayName: string | null | undefined, email: string): string {
  const trimmed = (displayName ?? '').trim();
  if (trimmed) return trimmed;
  const local = email.split('@', 1)[0]?.trim();
  return local || 'student';
}

/** Single lowercase initial inside the profile avatar ring (matching sources 1 and 2). */
export function profileInitial(displayName: string | null | undefined, email: string): string {
  const source = profileDisplayName(displayName, email);
  for (const { segment } of graphemes.segment(source)) {
    if (visibleChar.test(segment)) {
      return [...graphemes.segment(segment.toLocaleLowerCase())][0]?.segment ?? 'c';
    }
  }
  return 'c';
}

export interface StudyDayCell {
  index: number;
  isToday: boolean;
  active: boolean;
}

export interface StudyDaysBoard {
  cells: StudyDayCell[];
  activeCount: number;
  countLabel: string;
  ariaLabel: string;
}

const DAY_MS = 86_400_000;

function utcDayNumber(day: string): number | null {
  if (!isExamDate(day)) return null;
  const [year, month, dayNum] = day.split('-').map(Number) as [number, number, number];
  return Date.UTC(year, month - 1, dayNum) / DAY_MS;
}

/** Last 30 days ending on `today` (empty state when study-time tracking is not yet wired in). */
export function studyDaysBoard(activeDays: readonly string[] = [], today?: string): StudyDaysBoard {
  const todayNum = today ? utcDayNumber(today) : null;
  const activeSet = new Set<number>();
  if (todayNum !== null) {
    for (const day of activeDays) {
      const n = utcDayNumber(day);
      if (n !== null && n <= todayNum && n > todayNum - 30) activeSet.add(n);
    }
  }
  const cells: StudyDayCell[] = Array.from({ length: 30 }, (_, index) => {
    const offset = index - 29;
    const dayNum = todayNum !== null ? todayNum + offset : null;
    return {
      index,
      isToday: index === 29,
      active: dayNum !== null ? activeSet.has(dayNum) : false,
    };
  });
  const activeCount = cells.filter((cell) => cell.active).length;
  return {
    cells,
    activeCount,
    countLabel: `${activeCount} of the last 30 days`,
    ariaLabel: `${activeCount} of the last 30 days with 30 minutes of study`,
  };
}

export interface CountdownView {
  hasDate: boolean;
  statusText: string;
  days: string;
  hours: string;
  minutes: string;
}

/** Days, hours, and minutes until the saved exam date (empty dashes until a date is saved). */
export function countdownParts(examDate: string | null | undefined, nowMs: number): CountdownView {
  if (!examDate || !isExamDate(examDate)) {
    return { hasDate: false, statusText: 'no date yet', days: '–', hours: '–', minutes: '–' };
  }
  const [year, month, day] = examDate.split('-').map(Number) as [number, number, number];
  const targetMs = new Date(year, month - 1, day, 0, 0, 0, 0).getTime();
  const diffMs = Math.max(0, targetMs - nowMs);
  const totalMinutes = Math.floor(diffMs / 60_000);
  const days = Math.floor(totalMinutes / (60 * 24));
  const hours = Math.floor((totalMinutes % (60 * 24)) / 60);
  const minutes = totalMinutes % 60;
  return {
    hasDate: true,
    statusText: examDateWords(examDate),
    days: String(days),
    hours: String(hours),
    minutes: String(minutes),
  };
}

export interface MasterySummary {
  courseLabel: string;
  overall: number;
  tests: number;
  quizzes: number;
  adaptive: number;
  ariaLabel: string;
}

/** Phase 1 mastery summary: real course label when chosen, 0% rings until Task C mastery formula is wired in. */
export function courseMasterySummary(courseId?: string | null): MasterySummary {
  const courseLabel = courseId === 'med-surg-1' ? 'Med-Surg I' : 'Fundamentals';
  return {
    courseLabel,
    overall: 0,
    tests: 0,
    quizzes: 0,
    adaptive: 0,
    ariaLabel: '0% mastered: tests 0%, quizzes 0%, adaptive practice 0%',
  };
}

/** SVG stroke-dasharray matching Sources 1 and 2 (`0.01 1000` dot when 0%). */
export function ringDash(percent: number, radius: number): string {
  const clamped = Math.max(0, Math.min(100, percent));
  if (clamped <= 0) return '0.01 1000';
  const circumference = 2 * Math.PI * radius;
  const filled = (clamped / 100) * circumference;
  return `${filled.toFixed(2)} ${circumference.toFixed(2)}`;
}

export interface ProfileNumbers {
  dayStreak: number;
  cardsKnown: number;
  bestStreak: number;
  gamesPlayed: number;
}

/** Existing device/account numbers for the 4 bottom counters. */
export function profileNumbers(
  progress: Progress,
  decks: readonly DeckDefinition[],
  stats: GameStats,
  today: string,
): ProfileNumbers {
  const cardsKnown = progressView(progress, decks).overall.know;
  const totals = hubTotals(stats, today);
  return {
    dayStreak: totals.dayStreak,
    cardsKnown,
    bestStreak: totals.bestStreak,
    gamesPlayed: totals.played,
  };
}
