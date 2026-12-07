/**
 * Pure logic for "label it", image occlusion (ROADMAP Task 4c), kept separate so it can be unit tested.
 *
 * The built-in picture's file format: the image, its credit, and the boxes where its words sit. The page turns each box
 * into a mask to start from (src/islands/labelit/LabelItApp.tsx). The shape and card model is in src/islands/labelit/model.ts.
 */

export interface LabelImage {
  src: string;
  alt: string;
  /** The image's own size in pixels, so the page can keep its aspect ratio. */
  width: number;
  height: number;
  /** Who made the image and under what licence. No credit means no image (Task 4c). */
  credit: string;
}

/** One covered label. Its box is in percentages of the image: x and y are the top-left corner. */
export interface Label {
  id: string;
  text: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface LabelSet {
  id: string;
  image: LabelImage;
  labels: Label[];
}

/* ---------- Parsing ---------- */

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isText = (v: unknown): v is string => typeof v === 'string' && v.trim() !== '';
const isPercent = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 100;
const isSize = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0;

/** Rounding slack for boxes measured to a few decimals, so 33.33 + 66.67 still fits. */
const EDGE = 1e-9;

/**
 * Checks a label set and returns it, or throws one plain-English error naming the first problem found.
 * Every box must sit inside the image, ids must be unique, and every label needs text. The image needs a credit.
 */
export function parseSet(data: unknown): LabelSet {
  if (!isRecord(data)) throw new Error('A label set must be an object with an id, an image and labels.');
  if (!isText(data.id)) throw new Error('The label set needs an id.');
  const where = `Label set "${data.id}"`;

  const image = data.image;
  if (!isRecord(image)) throw new Error(`${where} needs an image.`);
  if (!isText(image.src)) throw new Error(`${where}: the image needs a src.`);
  if (!isText(image.alt)) throw new Error(`${where}: the image needs alt text.`);
  if (!isSize(image.width) || !isSize(image.height)) {
    throw new Error(`${where}: the image needs a width and height in pixels, both above 0.`);
  }
  if (!isText(image.credit)) throw new Error(`${where}: the image needs a credit line. No credit means no image.`);

  if (!Array.isArray(data.labels) || data.labels.length === 0) throw new Error(`${where} needs at least one label.`);

  const seen = new Set<string>();
  const labels = data.labels.map((raw: unknown, i): Label => {
    const at = `${where}, label ${i + 1}`;
    if (!isRecord(raw)) throw new Error(`${at} must be an object.`);
    if (!isText(raw.id)) throw new Error(`${at} needs an id.`);
    if (seen.has(raw.id)) throw new Error(`${where}: the label id "${raw.id}" is used more than once.`);
    seen.add(raw.id);
    if (!isText(raw.text)) throw new Error(`${at} ("${raw.id}") needs text.`);
    for (const key of ['x', 'y', 'w', 'h'] as const) {
      if (!isPercent(raw[key])) throw new Error(`${at} ("${raw.id}"): ${key} must be a percentage from 0 to 100.`);
    }
    const { x, y, w, h } = raw as Record<'x' | 'y' | 'w' | 'h', number>;
    if (w === 0 || h === 0) throw new Error(`${at} ("${raw.id}"): the box needs a width and height above 0.`);
    if (x + w > 100 + EDGE || y + h > 100 + EDGE) {
      throw new Error(`${at} ("${raw.id}"): the box runs past the edge of the image.`);
    }
    return { id: raw.id, text: raw.text, x, y, w, h };
  });

  return {
    id: data.id,
    image: { src: image.src, alt: image.alt, width: image.width, height: image.height, credit: image.credit },
    labels,
  };
}
