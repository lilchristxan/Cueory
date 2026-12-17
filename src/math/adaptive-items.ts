/**
 * Build time only: which practice items each med math lesson offers, as "activity|item" keys (ids only, never question
 * text or answers). The guide uses it to tell when a student has answered everything a lesson has, so it can move on.
 */
import samples from '../../content/samples/math-practice.json';
import { PRACTICE_LESSON } from './adaptive';

/** The practice activities whose answers are saved (the measure-it board saves nothing). */
export const RECORDED_ACTIVITIES: readonly string[] = Object.freeze(['quiz', 'step-builder', 'pump', 'is-this-safe']);

export function lessonItems(): Record<string, string[]> {
  const problems = samples.problems as Record<string, { id: string }>;
  const items: Record<string, string[]> = {};
  for (const page of samples.pages) {
    const lesson = PRACTICE_LESSON[page.module];
    const id = problems[page.activity]?.id;
    if (!lesson || !id || !RECORDED_ACTIVITIES.includes(page.activity)) continue;
    (items[lesson] ??= []).push(`${page.activity}|${id}`);
  }
  return items;
}
