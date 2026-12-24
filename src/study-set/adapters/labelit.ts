/**
 * Label it to and from a study set (docs/proposals/one-study-app.md, plan P7a). One picture with its covers is one
 * `occlusion` item and one asset. Two sources: a content file or lesson board picture (boxes in percent), and the
 * editor's board (shapes from 0 to 1).
 *
 * A picture is an address on this site or, for a student's own, the picture itself inside the set (`../picture.ts`). A
 * picture this side takes from a set is one `validate` accepts too. A content file holds only pictures on this site.
 * Reading never throws, whatever is in the set, and everything the other side cannot hold is listed in `leftOut` with a
 * plain reason. It stays in the set.
 */
import { LIMITS as DIAGRAM_LIMITS } from '../../islands/diagram';
import { parseSet, type Label, type LabelImage, type LabelSet } from '../../islands/labelit';
import { isMask, type Box, type Mode, type Point, type Shape } from '../../islands/labelit/model';
import { EMBEDDED, cleanPicture, embeddedProblem, isEmbedded } from '../picture';
import { LIMITS, type Asset, type ItemStatus, type Mask, type OcclusionItem, type OcclusionText, type StudySet } from '../types';

export interface NewSet {
  /** The set's own id, kept forever. */
  id: string;
  /** ISO 8601 UTC time. */
  now: string;
}

/** Something one side cannot hold: a whole item, or one `part` of it (a mask, a text or a field such as `tags`). */
export interface LeftOut {
  /** Missing when the part belongs to the set itself. */
  item?: string;
  part?: string;
  reason: string;
}

type Obj = Record<string, unknown>;

/** The title a set without one gets, because a set needs a title. */
const UNTITLED = 'Label it';
const TITLE_MAX = LIMITS.set.title.max;
/** The most masks and texts one picture opens with: the plan's limit for the shapes of a diagram. It gives none for a picture. */
const SHAPES_MAX = DIAGRAM_LIMITS.shapes;
/** The most corners of masks one save compares with texts: enough for 2,000 rectangles over 2,000 texts, and quick. */
const CHECKS_MAX = 4_000_000;
/** The longest answer made from covered text: the plan's limit for a card's back. */
const ANSWER_MAX = LIMITS.term.back.max;

const record = (value: unknown): value is Obj => typeof value === 'object' && value !== null && !Array.isArray(value);
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
const isText = (value: unknown): value is string => typeof value === 'string' && value.trim() !== '';
const isShare = (value: unknown): value is number => typeof value === 'number' && value >= 0 && value <= 1;
const isPoint = (value: unknown): value is Point => record(value) && isShare(value.x) && isShare(value.y);
/** One address on this site, so opening a file never loads a picture from somewhere else. */
const isOwnPicture = (path: unknown): path is string => typeof path === 'string' && /^\/(?![/\\])[^\\\u0000-\u001F\u007F]*$/.test(path);
const nameOf = (item: unknown, index = 0): string => (record(item) && typeof item.id === 'string' ? item.id : `item ${index + 1}`);
const boxOf = ({ x, y, w, h }: Box): Box => ({ x, y, w, h });
const objectFrom = <T>(entries: Array<[string, T]>): Record<string, T> => Object.fromEntries(entries) as Record<string, T>;

/* ---------- Naming what is left out ---------- */

/** The fields both sides read themselves, or that only say when and in what state the item was saved. */
const ITEM_FIELDS = ['id', 'kind', 'status', 'created', 'updated', 'asset', 'masks', 'texts', 'mode', 'ext'];
const MASK_FIELDS = ['id', 'shape', 'x', 'y', 'w', 'h', 'points', 'group', 'answer'];
const TEXT_FIELDS = ['id', 'x', 'y', 'w', 'h', 'text'];

const LABEL_FIELDS = ['id', 'text', 'x', 'y', 'w', 'h'];
const EDITOR = 'The Label it editor';
const CONTENT = 'A content file';

const isEmpty = (value: unknown): boolean =>
  value === undefined || value === null || (typeof value === 'string' && value.trim() === '') || (Array.isArray(value) && value.length === 0);
/** The fields of `owner` that say something and are not in `known`. */
const moreIn = (owner: object, known: readonly string[]): string[] => Object.entries(owner)
  .filter(([key, value]) => !known.includes(key) && !isEmpty(value) && !(record(value) && Object.values(value).every(isEmpty))).map(([key]) => key);

/** The fields of a set that are read, or that say only what kind of file it is. `ext.labelItFile` names the file it came from. */
const SET_FIELDS = ['format', 'version', 'id', 'title', 'language', 'created', 'updated', 'author', 'sample', 'assets', 'items', 'ext'];

/** Names every field of the set itself that `place` has no room for. */
function nameSetExtras(set: Obj, place: string, leftOut: LeftOut[]): void {
  const reason = `${place} has no place for this.`;
  const ext = record(set.ext) ? set.ext : {};
  const own = moreIn(savedOn(set), place === EDITOR ? ['header'] : []);
  const parts = [
    ...(place === CONTENT && set.title !== UNTITLED && !isEmpty(set.title) ? ['title'] : []), ...moreIn(set, SET_FIELDS),
    ...moreIn(ext, ['labelIt', 'labelItFile']).map((key) => `ext.${key}`), ...own.map((key) => `ext.labelIt.${key}`),
  ];
  for (const part of parts) leftOut.push({ part, reason });
}

/** Names every field of an item, its masks and its texts that `place` has no room for. `known` is what it reads from `ext.labelIt`. */
function nameExtras({ id, item, masks, texts }: Read, place: string, known: readonly string[], leftOut: LeftOut[]): void {
  const reason = `${place} has no place for this.`;
  for (const part of moreIn(item, ITEM_FIELDS)) leftOut.push({ item: id, part, reason });
  if (record(item.ext)) {
    for (const key of moreIn(item.ext, record(item.ext.labelIt) ? ['labelIt'] : [])) leftOut.push({ item: id, part: `ext.${key}`, reason });
    for (const key of moreIn(savedOn(item), known)) leftOut.push({ item: id, part: `ext.labelIt.${key}`, reason });
  } else if (!isEmpty(item.ext)) leftOut.push({ item: id, part: 'ext', reason });
  for (const [parts, fields] of [[masks, MASK_FIELDS], [texts, TEXT_FIELDS]] as const) {
    for (const part of parts) namePart(id, part.id, moreIn(part, fields), place, leftOut);
  }
}

function namePart(item: string, part: string, fields: readonly string[], place: string, leftOut: LeftOut[]): void {
  if (fields.length > 0) leftOut.push({ item, part, reason: `${place} has no place for its ${fields.join(', ')}.` });
}

/* ---------- Reading an item ---------- */

interface Read {
  id: string;
  item: Obj;
  image: LabelImage;
  masks: Mask[];
  texts: OcclusionText[];
}

/** The `occlusion` items of a set whose picture can be shown, with the masks and texts that can be drawn. */
function readItems(set: StudySet, leftOut: LeftOut[]): Read[] {
  const file: Obj = record(set) ? set : {};
  // An id two pictures share could mean either, so it means neither.
  const assets = new Map<unknown, Obj | undefined>();
  for (const asset of list(file.assets).filter(record)) assets.set(asset.id, assets.has(asset.id) ? undefined : asset);
  // The rules of `validate`. A picture is read once, however many items share it. Everyone can see a sample, so it has none of its own.
  const own = new Set(list(file.assets).filter((asset): asset is Obj => record(asset) && isEmbedded(asset.path)).slice(0, EMBEDDED.perSet));
  const checked = new Map<Obj, boolean>();
  const isKept = (asset: Obj): boolean => {
    if (!checked.has(asset)) checked.set(asset, file.sample !== true && own.has(asset) && embeddedProblem(asset.path as string, asset.width, asset.height) === undefined);
    return checked.get(asset)!;
  };
  return list(file.items).flatMap((item, index): Read[] => {
    const id = nameOf(item, index);
    if (!record(item) || item.kind !== 'occlusion') {
      leftOut.push({ item: id, reason: 'Only a picture with covers can open in Label it.' });
      return [];
    }
    const asset = assets.get(item.asset);
    const size = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value >= 1;
    if (!asset || asset.kind !== 'image' || !size(asset.width) || !size(asset.height) || !(isOwnPicture(asset.path) || isKept(asset))) {
      leftOut.push({ item: id, reason: 'Its picture is missing, cannot be used here, or shares its id with another.' });
      return [];
    }
    const words = (value: unknown): string => (typeof value === 'string' ? value : '');
    const parts = (value: unknown, name: string, fits: (part: Obj) => boolean): Obj[] => list(value).filter((part, at): part is Obj => {
      const partId = record(part) && isText(part.id) ? part.id : undefined;
      const ok = record(part) && partId !== undefined && [part.x, part.y, part.w, part.h].every(isShare) && part.w !== 0 && part.h !== 0 && fits(part);
      if (!ok) leftOut.push({ item: id, part: partId ?? `${name} ${at + 1}`, reason: `This ${name} cannot be drawn.` });
      return ok;
    });
    const masks = parts(item.masks, 'mask', ({ shape, points, group, answer }) =>
      (shape === 'rect' || shape === 'ellipse' || shape === 'polygon')
      && (points === undefined ? shape !== 'polygon' : Array.isArray(points) && points.every(isPoint) && (shape !== 'polygon' || points.length >= 3))
      && (group === undefined || typeof group === 'string') && (answer === undefined || typeof answer === 'string')) as unknown as Mask[];
    const texts = parts(item.texts, 'text', ({ text }) => typeof text === 'string') as unknown as OcclusionText[];
    const room = Math.max(0, SHAPES_MAX - masks.length);
    for (const { id: part } of [...masks.slice(SHAPES_MAX), ...texts.slice(room)]) {
      leftOut.push({ item: id, part, reason: `One picture opens with at most ${SHAPES_MAX} masks and texts.` });
    }
    return [{
      id, item,
      image: { src: asset.path as string, alt: words(asset.alt), width: asset.width, height: asset.height, credit: words(asset.credit) },
      masks: masks.slice(0, SHAPES_MAX), texts: texts.slice(0, room),
    }];
  });
}

/** What an adapter here keeps on an item or a set, under one name in `ext`. */
function savedOn(owner: Obj): Obj {
  return record(owner.ext) && record(owner.ext.labelIt) ? owner.ext.labelIt : {};
}

/* ---------- The editor's board ---------- */

export interface LabelBoard {
  /** The item's id. */
  id: string;
  /** The editor's `Picture`, and who made it (empty for a student's own). */
  picture: LabelImage;
  shapes: Shape[];
  mode: Mode;
  header: string;
  /** "Back extra". */
  extra: string;
  /**
   * What masks hide, by mask id, where no text shape says it. The editor does not show these. Each has the place it was
   * written for: once the mask is moved off that place, the words are no longer its answer and are not saved.
   */
  answers: Record<string, { text: string; at: Point }>;
}

const centerOf = ({ x, y, w, h }: Box): Point => ({ x: x + w / 2, y: y + h / 2 });
const inBox = (p: Point, { x, y, w, h }: Box): boolean => p.x >= x && p.x <= x + w && p.y >= y && p.y <= y + h;

/** Is this place under the mask itself, not only inside its box? */
function covers(mask: Shape, p: Point): boolean {
  if (!inBox(p, mask)) return false;
  if (mask.kind === 'ellipse') {
    const center = centerOf(mask);
    return ((p.x - center.x) / (mask.w / 2)) ** 2 + ((p.y - center.y) / (mask.h / 2)) ** 2 <= 1;
  }
  if (mask.kind !== 'polygon' || !mask.points) return true;
  let inside = false;
  mask.points.forEach((a, i) => {
    const b = mask.points!.at(i - 1)!;
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  });
  return inside;
}

/** The text shapes that say something, in reading order. */
const readingOrder = (shapes: readonly Shape[]): Shape[] =>
  shapes.filter((shape) => !isMask(shape) && isText(shape.text)).sort((a, b) => a.y - b.y || a.x - b.x);

/**
 * The words whose middle is under the mask, from texts in reading order. Undefined when there are none, and 'too-long'
 * when they are more than an answer can hold: nothing is cut, and the words are still there as text shapes.
 */
function coveredText(mask: Shape, texts: readonly Shape[]): { words: string } | 'too-long' | undefined {
  const found = texts.filter((text) => covers(mask, centerOf(text)));
  if (found.length === 0) return undefined;
  // Counted before joining, so a picture full of long texts never makes a huge string.
  const length = found.reduce((sum, { text }) => sum + text!.length + 2, -2);
  return length <= ANSWER_MAX ? { words: found.map(({ text }) => text).join('; ') } : 'too-long';
}

/** Moving and resizing can leave a number a hair outside the picture, which the format does not allow. */
const tidy = (value: number): number => (value < 0 && value > -1e-9 ? 0 : value > 1 && value < 1 + 1e-9 ? 1 : value);
const tidyBox = ({ x, y, w, h }: Box): Box => ({ x: tidy(x), y: tidy(y), w: tidy(w), h: tidy(h) });

export interface SavedBoard {
  set: StudySet;
  /** The masks that were saved without words they should have had, and a picture that could not be read, each with a reason. Every shape itself is saved. */
  leftOut: LeftOut[];
}

export function boardToSet(board: LabelBoard, { id, now }: NewSet): SavedBoard {
  const { picture, shapes, mode, header, extra, answers } = board;
  const texts = shapes.filter((shape) => !isMask(shape));
  const readable = readingOrder(texts);
  const leftOut: LeftOut[] = [];
  let checks = 0;
  /** A mask's own words while it is still on their place, or else those it covers. */
  const answerOf = (mask: Shape): string | undefined => {
    const known = Object.hasOwn(answers, mask.id) ? answers[mask.id]! : undefined;
    if (known && inBox(known.at, mask)) return known.text;
    // Each mask is compared with each text, so the work has a limit. A smaller mask later on may still fit in it.
    const cost = readable.length * Math.max(1, mask.points?.length ?? 1);
    const fits = checks + cost <= CHECKS_MAX;
    if (fits) checks += cost;
    const covered = fits ? coveredText(mask, readable) : undefined;
    if (typeof covered === 'object') return covered.words;
    const reason = !fits ? 'This picture has too many masks and texts to find the words under this mask.'
      : covered === 'too-long' ? `The words under it are longer than an answer can be (${ANSWER_MAX} characters).`
        : known ? 'It was moved off the place its words were written for.' : '';
    if (reason) leftOut.push({ item: board.id, part: mask.id, reason });
    return undefined;
  };
  const masks = shapes.filter(isMask).map((shape): Mask => {
    const answer = answerOf(shape);
    return {
      id: shape.id, shape: shape.kind as Mask['shape'], ...tidyBox(shape),
      ...(shape.points ? { points: shape.points.map(({ x, y }) => ({ x: tidy(x), y: tidy(y) })) } : {}),
      ...(shape.group === undefined ? {} : { group: shape.group }), ...(answer === undefined ? {} : { answer }),
    };
  });
  // The format lists masks and texts apart, so an order that mixes them is written down.
  const firstText = shapes.findIndex((shape) => !isMask(shape));
  const mixed = firstText >= 0 && shapes.slice(firstText).some(isMask);
  const kept = { ...(extra === '' ? {} : { extra }), ...(mixed ? { order: shapes.map((shape) => shape.id) } : {}) };
  const asTitle = header.trim() !== '' && header.length <= TITLE_MAX && header !== UNTITLED;
  const item: OcclusionItem = {
    id: board.id, kind: 'occlusion', status: 'draft', tags: [], sourceIds: [], created: now, updated: now, asset: 'picture', masks,
    texts: texts.map((shape) => ({ id: shape.id, ...tidyBox(shape), text: shape.text ?? '' })), mode,
    ...(Object.keys(kept).length > 0 ? { ext: { labelIt: kept } } : {}),
  };
  const asset = assetOf('picture', picture);
  if (/^\s*data:/i.test(picture.src) && cleanPicture(picture.src)?.otherColors) {
    leftOut.push({ item: board.id, part: 'picture', reason: 'Its color profile was removed, so its colors may look a little different.' });
  }
  if (asset.path === NO_PICTURE) leftOut.push({ item: board.id, part: 'picture', reason: 'The picture is damaged or incomplete.' });
  const set: StudySet = {
    format: 'cueory-study-set', version: 1, id, title: asTitle ? header : UNTITLED, description: '', language: 'en',
    created: now, updated: now, author: { name: '', origin: 'user' }, sample: false,
    scope: { course: '', module: '', objectives: [] }, tags: [], sources: [], assets: [asset], items: [item],
    ...(asTitle || header === '' ? {} : { ext: { labelIt: { header } } }),
  };
  return { set, leftOut };
}

/** Stands for a picture that could not be cleaned, so what it may carry never gets into a set. `validate` names it. */
const NO_PICTURE = 'data:image/png;base64,';

/** A student's own picture goes in clean: Label it keeps a small one as it was chosen, camera notes and all. */
function assetOf(id: string, { src, alt, width, height, credit }: LabelImage): Asset {
  return { id, kind: 'image', path: /^\s*data:/i.test(src) ? cleanPicture(src)?.path ?? NO_PICTURE : src, alt, width, height, credit };
}

/** Hands out ids that are not in `taken`, keeping an id as it is whenever it is free. A new one is at most `max` long. */
function idGiver(taken: Set<string>, max = Number.POSITIVE_INFINITY): (id: string) => string {
  const next = new Map<string, number>();
  return (id) => {
    let free = id;
    // Room for the number is taken off the end, so long ids that start the same count on together.
    const stem = id.slice(0, max - 8);
    for (let n = next.get(stem) ?? 2; taken.has(free); n += 1) {
      free = `${stem}-${n}`;
      next.set(stem, n + 1);
    }
    taken.add(free);
    return free;
  };
}

/** The number an id ends in, or 0 when it has none or one too long to count on from. Read from the end, so a long id costs nothing. */
function endNumber(id: string): number {
  let from = id.length;
  while (from > 0 && id.length - from <= 16 && id[from - 1]! >= '0' && id[from - 1]! <= '9') from -= 1;
  const number = Number(id.slice(from));
  return id.length - from <= 16 && Number.isSafeInteger(number) ? number : 0;
}

/** How many free numbers in a row the editor needs ahead of it: far more shapes than anyone draws in one sitting. */
const ROOM = 1_000_000;

/**
 * Where the editor's id counter must stand so that no new shape or group ("s4", "g5") gets an id already on a board: the
 * highest number any id ends in. A file can hold a number near 2^53, where counting on stops working; then it is the
 * next lower one with enough free numbers after it.
 */
function lastNumber(ids: Iterable<string>): number {
  const used = Array.from(ids, endNumber).sort((a, b) => b - a);
  let above = Number.MAX_SAFE_INTEGER;
  for (const number of used) {
    if (above - number > ROOM) return number;
    above = number;
  }
  return 0;
}

export interface BoardsView {
  boards: LabelBoard[];
  leftOut: LeftOut[];
  /** The number the editor's id counter must start from. */
  lastId: number;
}

export function setToBoards(set: StudySet): BoardsView {
  const leftOut: LeftOut[] = [];
  const read = readItems(set, leftOut);
  const file: Obj = record(set) ? set : {};
  const saved = savedOn(file).header;
  const title = typeof file.title === 'string' ? file.title : '';
  const header = title !== UNTITLED ? title : typeof saved === 'string' ? saved : '';
  const ids: string[] = [];
  nameSetExtras(file, EDITOR, leftOut);

  const boards = read.map((one): LabelBoard => {
    const { id, item, image, masks, texts } = one;
    nameExtras(one, EDITOR, ['extra', 'order', 'labels', 'id'], leftOut);
    for (const label of list(savedOn(item).labels).filter(record)) namePart(id, isText(label.id) ? label.id : 'ext.labelIt.labels', moreIn(label, LABEL_FIELDS), EDITOR, leftOut);
    // In the format a text, a mask and a group may share an id. In the editor they may not: a group named like a mask
    // would even swallow that mask's card. So the masks keep their ids, and whatever clashes gets a new one.
    const taken = new Set<string>();
    const give = idGiver(taken);
    const shapeIds = [...masks, ...texts].map((part) => give(part.id));
    const groups = new Map<string, string>();
    for (const { group } of masks) if (group !== undefined && !groups.has(group)) groups.set(group, '');
    const clear = [...groups.keys()].filter((group) => group !== '' && !taken.has(group));
    for (const group of clear) groups.set(group, give(group));
    // The editor reads an empty group name as no group.
    for (const [group, name] of groups) if (name === '') groups.set(group, give(group || 'group'));

    const maskShapes = masks.map(({ shape, points, group, x, y, w, h }, i): Shape => ({
      id: shapeIds[i]!, kind: shape, ...(shape === 'polygon' ? cornerBox(points!, { x, y, w, h }) : { x, y, w, h }),
      ...(points ? { points: points.map((p) => ({ x: p.x, y: p.y })) } : {}), ...(group === undefined ? {} : { group: groups.get(group)! }),
    }));
    const textShapes = texts.map((text, i): Shape => ({ id: shapeIds[masks.length + i]!, kind: 'text', text: text.text, ...boxOf(text) }));
    const readable = readingOrder(textShapes);
    const answers = masks.flatMap(({ answer }, i): Array<[string, { text: string; at: Point }]> => {
      const shape = maskShapes[i]!;
      // Words a text shape already gives are read from it again, so that editing the text changes the answer.
      const covered = answer === undefined ? undefined : coveredText(shape, readable);
      return answer === undefined || (typeof covered === 'object' && covered.words === answer) ? [] : [[shape.id, { text: answer, at: centerOf(shape) }]];
    });

    const kept = savedOn(item);
    const place = new Map(list(kept.order).map((shapeId, i) => [shapeId, i]));
    const shapes = [...maskShapes, ...textShapes].sort((a, b) => (place.get(a.id) ?? place.size) - (place.get(b.id) ?? place.size));
    for (const shapeId of taken) ids.push(shapeId);
    return {
      id, picture: image, shapes, mode: item.mode === 'one' ? 'one' : 'all', header, extra: typeof kept.extra === 'string' ? kept.extra : '',
      answers: objectFrom(answers),
    };
  });

  return { boards, leftOut, lastId: lastNumber(ids) };
}

/** The editor needs a polygon's box to match its corners. A box that already does is kept exactly. */
function cornerBox(points: readonly Point[], box: Box): Box {
  let [left, top, right, bottom] = [1, 1, 0, 0];
  for (const { x, y } of points) {
    left = Math.min(left, x);
    top = Math.min(top, y);
    right = Math.max(right, x);
    bottom = Math.max(bottom, y);
  }
  const near = (a: number, b: number) => Math.abs(a - b) < 1e-6;
  const fits = near(left, box.x) && near(top, box.y) && near(right, box.x + box.w) && near(bottom, box.y + box.h);
  return fits ? box : { x: left, y: top, w: right - left, h: bottom - top };
}

/* ---------- Content: boxes in percent ---------- */

/** The number that `percent / 100` came from, for any number of up to 12 digits. */
const toPercent = (share: number): number => Number((share * 100).toPrecision(12));

/** A lesson board's labels carry more than the board needs (an objective, a level); all of it is kept in `ext`. */
const moreOf = (label: Label): Array<[string, unknown]> => Object.entries(label).filter(([key]) => !LABEL_FIELDS.includes(key));

/**
 * One set from the pictures of a content file or a lesson board: an item and an asset for each, both with the picture's
 * id. A picture whose id is taken gets a new one, and its own is kept in `ext`.
 */
export function labelSetsToSet(pictures: readonly LabelSet[], { id, now }: NewSet, { title = UNTITLED, status = 'sample' as ItemStatus } = {}): StudySet {
  const give = idGiver(new Set(), LIMITS.item.id.max);
  const ids = pictures.map((picture) => give(picture.id));
  return structuredClone({
    format: 'cueory-study-set', version: 1, id, title, description: '', language: 'en', created: now, updated: now,
    author: { name: '', origin: status === 'sample' ? 'cueory-sample' : 'user' }, sample: status === 'sample',
    scope: { course: '', module: '', objectives: [] }, tags: [], sources: [],
    assets: pictures.map((picture, i) => assetOf(ids[i]!, picture.image)),
    items: pictures.map((picture, i): OcclusionItem => {
      const more = picture.labels.filter((label) => moreOf(label).length > 0).map((label) => ({ id: label.id, ...Object.fromEntries(moreOf(label)) }));
      const kept = { ...(more.length > 0 ? { labels: more } : {}), ...(ids[i] === picture.id ? {} : { id: picture.id }) };
      return {
        id: ids[i]!, kind: 'occlusion', status, tags: [], sourceIds: [], created: now, updated: now, asset: ids[i]!,
        masks: picture.labels.map(({ id: maskId, text, x, y, w, h }) => ({ id: maskId, shape: 'rect', x: x / 100, y: y / 100, w: w / 100, h: h / 100, answer: text })),
        texts: [], mode: 'all', ...(Object.keys(kept).length > 0 ? { ext: { labelIt: kept } } : {}),
      };
    }),
  } satisfies StudySet);
}

/** One picture as content, or undefined when the board's own `parseSet` would refuse it. */
function labelSetOf(one: Read, leftOut: LeftOut[]): LabelSet | undefined {
  const { id, item, image, masks, texts } = one;
  if (!isOwnPicture(image.src)) {
    leftOut.push({ item: id, reason: 'A content file needs a picture on this site.' });
    return undefined;
  }
  const parts: LeftOut[] = [];
  const leave = (part: string, reason: string) => { parts.push({ item: id, part, reason }); };
  const kept = savedOn(item);
  const maskIds = new Set<unknown>(masks.map((mask) => mask.id));
  const more = new Map<unknown, Obj>();
  for (const label of list(kept.labels).filter(record)) {
    if (maskIds.has(label.id) && !more.has(label.id)) more.set(label.id, label);
    else namePart(id, isText(label.id) ? label.id : 'ext.labelIt.labels', moreIn(label, LABEL_FIELDS), CONTENT, parts);
  }
  const seen = new Set<string>();
  const labels = masks.flatMap((mask): Label[] => {
    const [x, y, w, h] = [mask.x, mask.y, mask.w, mask.h].map(toPercent) as [number, number, number, number];
    if (mask.shape !== 'rect' || mask.group !== undefined) leave(mask.id, 'A content file holds only single rectangles.');
    else if (!isText(mask.answer)) leave(mask.id, 'It has no words, and a content file needs them.');
    else if (seen.has(mask.id)) leave(mask.id, 'Its id is used twice.');
    // The same slack as `parseSet`, in percent.
    else if (x + w > 100 + 1e-9 || y + h > 100 + 1e-9) leave(mask.id, 'It runs past the edge of the picture.');
    else {
      seen.add(mask.id);
      const extra = Object.entries(more.get(mask.id) ?? {}).filter(([key]) => !LABEL_FIELDS.includes(key));
      return [{ ...Object.fromEntries(extra), id: mask.id, text: mask.answer, x, y, w, h }];
    }
    return [];
  });
  for (const text of texts) leave(text.id, 'A content file has no text shapes.');
  if (item.mode === 'one') leave('mode', 'A content file cannot say which covers show.');
  nameExtras(one, CONTENT, ['order', 'labels', 'id'], parts);
  try {
    parseSet({ id, image, labels });
  } catch {
    leftOut.push({ item: id, reason: 'A content file needs a described and credited picture, and at least one rectangle with words.' });
    return undefined;
  }
  for (const part of parts) leftOut.push(part);
  return { id: isText(kept.id) ? kept.id : id, image, labels };
}

/** The pictures of a set as content: covers with words, in percent. The board's own `parseSet` accepts each of them. */
export function setToLabelSets(set: StudySet): { pictures: LabelSet[]; leftOut: LeftOut[] } {
  const leftOut: LeftOut[] = [];
  nameSetExtras(record(set) ? set : {}, CONTENT, leftOut);
  const pictures = readItems(set, leftOut).flatMap((one) => labelSetOf(one, leftOut) ?? []);
  return { pictures, leftOut };
}

/** A lesson's label-it file, as the `label-it` collection in src/content.config.ts reads it. */
export interface LabelItFile extends LabelSet {
  lesson: string;
  status: 'sample';
}

export function labelFileToSet(file: LabelItFile, now: string): StudySet {
  const { id, lesson, status, image, labels } = file;
  return { ...labelSetsToSet([{ id, image, labels }], { id: `set-label-it-${id}`, now }), ext: { labelItFile: { id, lesson, status } } };
}

/** The `label-it` collection's own rules in src/content.config.ts, which a file must meet to build. */
const fitsFile = ({ src, alt, credit }: LabelImage): boolean =>
  /^\/[\w\-./]+\.(svg|png|webp|jpg)$/.test(src) && alt.length <= 300 && credit.length <= 300;

/**
 * The content file a set was made from, with the set's present picture and labels. A file holds one picture and is always
 * a sample, so any other picture, and one that is not a sample, is left out. Null when the set did not come from a file,
 * or its picture no longer fits one.
 */
export function setToLabelFile(set: StudySet): { file: LabelItFile; leftOut: LeftOut[] } | null {
  const about = record(set) && record(set.ext) ? set.ext.labelItFile : undefined;
  if (!record(about) || !isText(about.id) || !isText(about.lesson) || about.status !== 'sample' || set.sample !== true) return null;
  // Sorted out before reading: a draft never ends up in a file that says it is a sample.
  const samples: Obj[] = [];
  const leftOut: LeftOut[] = [];
  nameSetExtras(set as unknown as Obj, CONTENT, leftOut);
  list(set.items).forEach((item, index) => {
    if (record(item) && item.status === 'sample') samples.push(item);
    else leftOut.push({ item: nameOf(item, index), reason: 'A content file holds only samples.' });
  });
  let file: LabelItFile | undefined;
  for (const one of readItems({ ...set, items: samples as unknown as StudySet['items'] }, leftOut)) {
    // The first picture that fits is the file's, and only its own parts are named.
    const parts: LeftOut[] = [];
    const picture = file ? undefined : labelSetOf(one, parts);
    if (!picture || !fitsFile(picture.image)) {
      leftOut.push({ item: one.id, reason: file ? 'A content file holds one picture.' : 'Its picture or its covers do not fit a content file.' });
      continue;
    }
    for (const part of parts) leftOut.push(part);
    // The file's schema has no more than these six fields for a label.
    const labels = picture.labels.map((label): Label => {
      namePart(one.id, label.id, moreIn(label, LABEL_FIELDS), CONTENT, leftOut);
      const { id, text, x, y, w, h } = label;
      return { id, text, x, y, w, h };
    });
    file = { id: about.id, lesson: about.lesson, status: 'sample', image: picture.image, labels };
  }
  return file ? { file, leftOut } : null;
}
