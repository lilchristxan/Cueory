import { getEntry } from 'astro:content';
import type { MathCourse, MathModule, PracticeActivity } from './course-schema';

/** The sample course, read once per build from content/samples/math-course/course.json. */
export async function loadCourse(): Promise<MathCourse> {
  const entry = await getEntry('mathCourse', 'course');
  if (!entry) throw new Error('content/samples/math-course/course.json is missing.');
  return entry.data;
}

export const courseHome = '/learn/math';
export const moduleHref = (id: string) => `${courseHome}/${id}`;
export const practiceHref = (module: string, activity: PracticeActivity) => `${courseHome}/${module}/practice/${activity}`;

export type LessonState = 'done' | 'now' | 'later';

/** A lesson's state from the sample progress: the first lesson after the finished ones is the one in progress. */
export function lessonState(module: MathModule, index: number, isCurrentModule: boolean): LessonState {
  if (index < module.done) return 'done';
  return isCurrentModule && index === module.done ? 'now' : 'later';
}

export function totals(course: MathCourse) {
  const lessons = course.modules.reduce((sum, module) => sum + module.lessons.length, 0);
  const done = course.modules.reduce((sum, module) => sum + module.done, 0);
  return { lessons, done, percent: Math.round((100 * done) / lessons) };
}

/** The status chip on a module card of the course home. */
export function moduleChip(module: MathModule, isCurrent: boolean): { text: string; tone: 'good' | 'ink' | 'accent' } | undefined {
  const total = module.lessons.length;
  if (module.done === total) return { text: 'done', tone: 'good' };
  if (isCurrent) return { text: "you're here", tone: 'ink' };
  if (module.done > 0) return { text: `${module.done} of ${total}`, tone: 'accent' };
  return undefined;
}

export function skillState(percent: number | null): 'strong' | 'getting there' | 'needs work' | 'not started' {
  if (percent === null) return 'not started';
  if (percent >= 80) return 'strong';
  if (percent >= 50) return 'getting there';
  return 'needs work';
}

/** Ring geometry: the arc length for a percent, so pages and tests share one formula. */
export function ringArc(percent: number, size: number, stroke: number) {
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  return { radius, circumference, dash: (circumference * percent) / 100 };
}
