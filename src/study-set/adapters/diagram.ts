/**
 * The diagram editor to and from a study set (docs/proposals/one-study-app.md, plan P7b). One diagram is one `diagram`
 * item, with its shapes and links exactly as the editor keeps them (`islands/diagram.ts`). JSON only: draw.io files and
 * pictures have their own code.
 *
 * Writing keeps every shape and link, also past the editor's limits: `validate` names what is over one. Reading never
 * throws, whatever is in the set, and everything the editor cannot hold is listed in `leftOut` with a plain reason. It
 * stays in the set.
 */
import { KIND_DEFAULTS, LIMITS, SWATCH_NAMES, type ArrowEnd, type Diagram, type Link, type Shape } from '../../islands/diagram';
import { LIMITS as SET_LIMITS, type DiagramItem, type StudySet } from '../types';

export interface NewSet {
  /** The set's own id, kept forever. */
  id: string;
  /** ISO 8601 UTC time. */
  now: string;
}

/** Something the editor cannot hold: a whole item, or one `part` of it (a shape, a link or a field such as `tags`). */
export interface LeftOut {
  /** Missing when the part belongs to the set itself. */
  item?: string;
  part?: string;
  reason: string;
}

export interface NamedDiagram {
  /** The item's id. */
  id: string;
  title: string;
  diagram: Diagram;
}

type Obj = Record<string, unknown>;

/** The version of the shapes and links below, kept in each item's `ext`. */
const DIAGRAM_VERSION = 1;
/** The title a set without one gets, because a set needs a title. */
const UNTITLED = 'Diagram';

const record = (value: unknown): value is Obj => typeof value === 'object' && value !== null && !Array.isArray(value);
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
const isString = (value: unknown): value is string => typeof value === 'string';
const isText = (value: unknown): value is string => isString(value) && value.trim() !== '';
const isFlag = (value: unknown): boolean => typeof value === 'boolean';
const between = (low: number, high: number) => (value: unknown): boolean => typeof value === 'number' && value >= low && value <= high;
const oneOf = (...allowed: string[]) => (value: unknown): boolean => isString(value) && allowed.includes(value);

/** A copy without the fields that are there but undefined, which a file cannot hold. */
const copy = <T extends object>(value: T): T => Object.fromEntries(Object.entries(value).filter(([, field]) => field !== undefined)) as T;

/* ---------- Writing ---------- */

export function diagramToSet({ id: itemId, title, diagram }: NamedDiagram, { id, now }: NewSet): StudySet {
  const asTitle = isText(title) && title.length <= SET_LIMITS.set.title.max && title !== UNTITLED;
  const item: DiagramItem = {
    id: itemId, kind: 'diagram', status: 'draft', tags: [], sourceIds: [], created: now, updated: now,
    shapes: diagram.shapes.map((shape) => ({ ...copy(shape), ...(shape.cells ? { cells: [...shape.cells] } : {}) })), links: diagram.links.map(copy),
    ext: { diagramVersion: DIAGRAM_VERSION },
  };
  return {
    format: 'cueory-study-set', version: 1, id, title: asTitle ? title : UNTITLED, description: '', language: 'en',
    created: now, updated: now, author: { name: '', origin: 'user' }, sample: false,
    scope: { course: '', module: '', objectives: [] }, tags: [], sources: [], assets: [], items: [item],
    // A title that a set cannot have, for example an empty one.
    ...(asTitle || title === '' ? {} : { ext: { diagram: { title } } }),
  };
}

/* ---------- Reading ---------- */

/** What each field of a shape or a link must be. The first list must be there and fit, or it cannot be drawn. */
type Fields = Record<string, (value: unknown) => boolean>;
const swatch = oneOf(...Object.keys(SWATCH_NAMES));
const SHAPE_NEEDS: Fields = {
  id: (value) => isText(value) && value.length <= 64, kind: oneOf(...Object.keys(KIND_DEFAULTS)),
  x: between(-LIMITS.coord, LIMITS.coord), y: between(-LIMITS.coord, LIMITS.coord),
  w: between(LIMITS.minW, LIMITS.maxSize), h: between(LIMITS.minH, LIMITS.maxSize),
};
const SHAPE_MAY: Fields = {
  text: isString, swatch, dashed: isFlag, bold: isFlag, soft: isFlag, align: oneOf('center'), size: between(8, 96),
  cols: between(1, 8), rows: between(1, 12), cells: (value) => Array.isArray(value) && value.every(isString),
};
const LINK_NEEDS: Fields = { id: isText, from: isString, to: isString };
const LINK_MAY: Fields = { head: oneOf('filled', 'open', 'none'), dashed: isFlag, swatch, route: oneOf('auto', 'straight') };

const EDITOR = 'The diagram editor';
const NO_PLACE = `${EDITOR} has no place for this.`;
/** The fields that are read, or that only say when and in what state something was saved. A picture belongs to an item of another kind. */
const SET_FIELDS = ['format', 'version', 'id', 'title', 'language', 'created', 'updated', 'author', 'sample', 'assets', 'items', 'ext'];
const ITEM_FIELDS = ['id', 'kind', 'status', 'created', 'updated', 'shapes', 'links', 'ext'];

const isEmpty = (value: unknown): boolean =>
  value === undefined || value === null || (isString(value) && value.trim() === '') || (Array.isArray(value) && value.length === 0);
/** The fields of `owner` that say something and are not in `known`. */
const moreIn = (owner: Obj, known: readonly string[]): string[] => Object.entries(owner)
  .filter(([key, value]) => !known.includes(key) && !isEmpty(value) && !(record(value) && Object.values(value).every(isEmpty))).map(([key]) => key);

export interface DiagramsView {
  /** One for each `diagram` item. Each takes the set's title, because a `diagram` item has none of its own. */
  diagrams: NamedDiagram[];
  leftOut: LeftOut[];
}

export function setToDiagrams(set: StudySet): DiagramsView {
  const file: Obj = record(set) ? set : {};
  const leftOut: LeftOut[] = [];
  const ext = record(file.ext) ? file.ext : {};
  const saved = record(ext.diagram) ? ext.diagram : {};
  if (file.sample === true) leftOut.push({ part: 'sample', reason: 'A diagram that is saved again is no longer marked as a sample.' });
  for (const part of moreIn(file, SET_FIELDS)) leftOut.push({ part, reason: NO_PLACE });
  for (const key of moreIn(ext, record(ext.diagram) ? ['diagram'] : [])) leftOut.push({ part: `ext.${key}`, reason: NO_PLACE });
  for (const key of moreIn(saved, ['title'])) leftOut.push({ part: `ext.diagram.${key}`, reason: NO_PLACE });

  const title = isString(file.title) && file.title !== UNTITLED ? file.title : isString(saved.title) ? saved.title : '';
  const diagrams = list(file.items).flatMap((item, index): NamedDiagram[] => {
    const id = record(item) && isString(item.id) ? item.id : `item ${index + 1}`;
    if (!record(item) || item.kind !== 'diagram') {
      leftOut.push({ item: id, reason: `Only a diagram can open in ${EDITOR.toLowerCase()}.` });
      return [];
    }
    return [{ id, title, diagram: readDiagram(id, item, leftOut) }];
  });
  return { diagrams, leftOut };
}

function readDiagram(item: string, data: Obj, leftOut: LeftOut[]): Diagram {
  const leave = (part: string, reason: string) => { leftOut.push({ item, part, reason }); };
  for (const part of moreIn(data, ITEM_FIELDS)) leave(part, NO_PLACE);
  const ext = record(data.ext) ? data.ext : {};
  for (const key of moreIn(ext, ['diagramVersion'])) leave(`ext.${key}`, NO_PLACE);
  if (!isEmpty(ext.diagramVersion) && ext.diagramVersion !== DIAGRAM_VERSION) {
    leave('ext.diagramVersion', `It was saved by another version of ${EDITOR.toLowerCase()}, so some of it may be missing.`);
  }

  /** The shapes or links that can be drawn, at most `max`, each with only the fields the editor knows. */
  const read = (field: 'shapes' | 'links', needs: Fields, may: Fields, max: number, problem: (part: Obj) => string): Obj[] => {
    if (!Array.isArray(data[field]) && !isEmpty(data[field])) leave(field, `The ${field} cannot be read.`);
    const known = [...Object.keys(needs), ...Object.keys(may)];
    const name = field === 'shapes' ? 'shape' : 'link';
    const out: Obj[] = [];
    list(data[field]).forEach((part, at) => {
      const partId = record(part) && isText(part.id) ? part.id : `${name} ${at + 1}`;
      if (!record(part) || !Object.entries(needs).every(([key, fits]) => fits(part[key]))) { leave(partId, `This ${name} cannot be drawn.`); return; }
      const reason = problem(part);
      if (reason) { leave(partId, reason); return; }
      if (out.length >= max) { leave(partId, `A diagram holds at most ${max} ${field}.`); return; }
      ids.add(part.id);
      const wrong = Object.entries(may).filter(([key, fits]) => part[key] !== undefined && !fits(part[key])).map(([key]) => key);
      const lost = [...wrong, ...moreIn(part, known)];
      if (lost.length > 0) leave(partId, `${EDITOR} has no place for its ${lost.join(', ')}.`);
      out.push(Object.fromEntries(known.filter((key) => part[key] !== undefined && !wrong.includes(key)).map((key) => [key, part[key]])));
    });
    return out;
  };

  /** Shapes and links share one list of ids in the editor. */
  const ids = new Set<unknown>();
  const twice = (part: Obj): string => (ids.has(part.id) ? 'Its id is used twice.' : '');
  const shapes = read('shapes', SHAPE_NEEDS, SHAPE_MAY, LIMITS.shapes, twice).map((part): Shape => {
    const shape = { text: '', ...part } as unknown as Shape;
    // Opened whole, and saved whole when it is not touched. The editor cuts a text only when the student changes it.
    if ([shape.text, ...(shape.cells ?? [])].some((words) => words.length > LIMITS.text)) {
      leave(shape.id, `The editor keeps ${LIMITS.text} characters of a text. A longer one here will be cut if it is changed.`);
    }
    return shape.kind === 'table' ? table(shape, (reason) => leave(shape.id, reason)) : shape.cells ? { ...shape, cells: [...shape.cells] } : shape;
  });
  const shapeIds = new Set<unknown>(shapes.map((shape) => shape.id));
  const links = read('links', LINK_NEEDS, LINK_MAY, LIMITS.links, (part) => {
    if (!shapeIds.has(part.from) || !shapeIds.has(part.to)) return 'A shape it joins is not in the diagram.';
    return part.from === part.to ? 'It joins a shape to itself.' : twice(part);
  }).map((part): Link => ({ head: 'filled' as ArrowEnd, ...part }) as unknown as Link);
  return { shapes, links };
}

/** A table with one text for every cell of its grid, as the editor draws it. A table without a size is 3 by 3, as a new one is. */
function table(shape: Shape, leave: (reason: string) => void): Shape {
  const cols = Math.floor(shape.cols ?? 3);
  const rows = Math.floor(shape.rows ?? 3);
  const cells = shape.cells ?? [];
  if (cells.length > cols * rows && cells.slice(cols * rows).some(isText)) leave('Its text does not fit its columns and rows.');
  if ((shape.cols ?? cols) !== cols || (shape.rows ?? rows) !== rows) leave('A table has whole columns and rows only.');
  return { ...shape, cols, rows, cells: Array.from({ length: cols * rows }, (_, i) => cells[i] ?? '') };
}
