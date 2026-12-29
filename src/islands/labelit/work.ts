import type { Picture } from './Canvas';
import type { Mode, Point, Shape } from './model';

/** The most masks and texts one picture holds: what a study set opens with. */
export const LABELIT_MAX_SHAPES = 200;
export const LABELIT_SHAPE_LIMIT_MESSAGE = 'One picture holds at most 200 masks and texts.';

/** Everything on a board except its shapes. */
export interface Sheet {
  boardId: string;
  picture: Picture;
  credit: string;
  answers: Record<string, { text: string; at: Point }>;
  mode: Mode;
  header: string;
  extra: string;
}

/** One undo step: the shapes, and which sheet they are on. An import adds a sheet, so Undo brings the old one back. */
export interface Step {
  sheet: number;
  shapes: Shape[];
}

/** True when the board is not the untouched built-in one, so importing asks before replacing it. */
export function hasLabelItWork(sheet: Sheet, shapes: readonly Shape[], untouched: Sheet, seed: readonly Shape[]): boolean {
  return sheet.picture.src !== untouched.picture.src || sheet.header !== untouched.header || sheet.extra !== untouched.extra
    || JSON.stringify(shapes) !== JSON.stringify(seed);
}
