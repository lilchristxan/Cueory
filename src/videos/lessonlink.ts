import { normalizeLessonId } from '../lessons/catalog';

/** The canonical address of the lesson a video belongs to, or undefined when the catalog has no such lesson (so no link is drawn). */
export function lessonHref(lesson: string, lessons: readonly { id: string; href: string }[]): string | undefined {
  const id = normalizeLessonId(lesson);
  return lessons.find((entry) => entry.id === id)?.href;
}
