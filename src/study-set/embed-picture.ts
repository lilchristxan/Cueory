/**
 * Turns a picture a student chose into a study set's own copy of it (docs/proposals/one-study-app.md, plan P7c). It happens
 * in this browser tab: nothing is sent or stored. Load it when a student picks a picture, not with the page.
 *
 * The copy holds the picture alone: no camera notes, words or anything else a file can carry (`picture.ts`).
 * Masks and texts are shares of the picture, so scaling moves none of them. A photo's turn (EXIF) is drawn into the copy,
 * and the width and height are those of the turned picture.
 */
import { MAX_PICTURE_BYTES, fitPicture, readAsAddress } from '../islands/labelit/fitpicture';
import { cleanPicture, embeddedProblem, hasOtherColors, readPicture } from './picture';
import type { Asset } from './types';

/** More pixels than this can freeze or crash a phone when opened: a small file can claim billions. Phone photos have up to 50 million. */
export const MAX_PIXELS = 64_000_000;

const MESSAGES = {
  empty: 'That file is empty.',
  type: 'Choose a PNG, JPEG, WebP or GIF picture.',
  bytes: 'Choose a picture under 10 MB.',
  pixels: 'That picture is too large. Choose one with smaller dimensions.',
  open: 'That picture could not be opened.',
  size: 'That picture is too detailed to keep. Choose a smaller one.',
} as const;

export type EmbedProblem = keyof typeof MESSAGES;
/** `note` is for the student: something about the picture is not as it was. */
export type Embedded = { ok: true; asset: Asset; note?: string } | { ok: false; problem: EmbedProblem; message: string };

const STILL = 'This picture moves. Only its first frame was kept.';

const refuse = (problem: EmbedProblem): Embedded => ({ ok: false, problem, message: MESSAGES[problem] });

/** Never throws. The asset it gives always passes `validate`. */
export async function embedPicture(file: Blob, { id, alt = '', credit = '' }: { id: string; alt?: string; credit?: string }): Promise<Embedded> {
  if (file.size === 0) return refuse('empty');
  if (file.size > MAX_PICTURE_BYTES) return refuse('bytes');
  try {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const picture = readPicture(bytes);
    if (!picture) return refuse(/^image\/(png|jpeg|webp|gif)$/.test(file.type) && !startsLikeText(bytes) ? 'open' : 'type');
    if (picture.width * picture.height > MAX_PIXELS) return refuse('pixels');
    // The bytes decide the type, not the file's name. A photo, a turned drawing and one in other colors than sRGB are redrawn,
    // which turns and converts them; other drawings keep their pixels.
    const raw = await readAsAddress(new Blob([bytes, new Uint8Array(picture.missingEnd ?? [])], { type: picture.type }));
    const redraw = picture.type === 'image/jpeg' || picture.type === 'image/webp' || picture.turn > 1 || await hasOtherColors(picture);
    const { src, width, height } = await fitPicture(raw, { redraw });
    // Some browsers write notes of their own into a picture they draw, so every copy is cleaned.
    const path = cleanPicture(src)?.path;
    if (path === undefined || embeddedProblem(path, width, height) !== undefined) return refuse('open');
    const asset: Asset = { id, kind: 'image', path, alt, width, height, credit };
    return picture.moves && src !== raw ? { ok: true, asset, note: STILL } : { ok: true, asset };
  } catch (error) {
    return refuse(error instanceof Error && error.message === 'size' ? 'size' : 'open');
  }
}

/** An SVG or a web page under a picture's name is the wrong type, not a broken picture. */
const startsLikeText = (bytes: Uint8Array): boolean => /^\uFEFF?\s*</.test(new TextDecoder().decode(bytes.subarray(0, 64)));
