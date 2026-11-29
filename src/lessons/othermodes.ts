import type { CatalogLesson } from './catalog';
import { studyModes } from '../config/modes';

/** The other ways to study a lesson, for the menu in a study screen's top bar. */
export function otherModesOf(lesson: CatalogLesson, current: string): { href: string; name: string }[] {
  return lesson.modes
    .filter((mode) => mode.id !== current)
    .map((mode) => ({ href: mode.href, name: studyModes.find((known) => known.id === mode.id)?.name ?? mode.id }));
}
