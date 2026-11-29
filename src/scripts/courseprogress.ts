/**
 * Course progress for the library page: the share of open-lesson cards studied on this device, and the lesson the
 * "continue" link points to. "Studied" means a card sits in the know or still-learning pile in this browser's saved
 * progress. It is not mastery and not an adaptive score. Pure functions, unit tested (tests/unit/courseprogress.test.ts).
 */
import { deckProgress, type Progress } from './progress';

export interface CourseLesson {
  name: string;
  href: string;
  /** Held-back lessons are listed as coming soon and never counted or linked. */
  held: boolean;
  deckId?: string;
  cardIds: string[];
}

export interface CourseSummary {
  studied: number;
  total: number;
  /** Whole percent, 0 to 100. */
  percent: number;
  continueLesson: { name: string; href: string } | undefined;
}

function studiedCount(saved: Progress | undefined, lesson: CourseLesson): number {
  if (!saved || !lesson.deckId) return 0;
  const deck = deckProgress(saved, lesson.deckId);
  const recorded = new Set([...deck.know, ...deck.learning]);
  return lesson.cardIds.filter((id) => recorded.has(id)).length;
}

export function summarizeCourse(lessons: CourseLesson[], saved: Progress | undefined): CourseSummary {
  const open = lessons.filter((lesson) => !lesson.held);
  let studied = 0;
  let total = 0;
  let next: CourseLesson | undefined;
  for (const lesson of open) {
    if (!lesson.deckId) continue;
    const count = studiedCount(saved, lesson);
    studied += count;
    total += lesson.cardIds.length;
    if (!next && count < lesson.cardIds.length) next = lesson;
  }
  const target = next ?? open[0];
  return {
    studied,
    total,
    percent: total > 0 ? Math.floor((studied / total) * 100) : 0,
    continueLesson: target ? { name: target.name, href: target.href } : undefined,
  };
}

export function courseProgressText(summary: CourseSummary): string {
  return summary.percent + '% of open lesson cards studied on this device';
}
