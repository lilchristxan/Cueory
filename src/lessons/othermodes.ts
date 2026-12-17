import type { CatalogLesson } from './catalog';
import { studyModes } from '../config/modes';

/** The other ways to study a lesson, for the menu in a study screen's top bar. Modes a student cannot choose are left out. */
export function otherModesOf(lesson: CatalogLesson, current: string): { href: string; name: string }[] {
  return lesson.modes
    .filter((mode) => mode.id !== current)
    .flatMap((mode) => {
      const known = studyModes.find((candidate) => candidate.id === mode.id);
      return known ? [{ href: mode.href, name: known.name.charAt(0).toUpperCase() + known.name.slice(1) }] : [];
    });
}
