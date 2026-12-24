/**
 * The rules for a picture kept inside a study set (docs/proposals/one-study-app.md, sections 3.6 and 3.7, plan P7c). Such a
 * picture is a data address in an asset's `path`. No browser needed here: `validate.ts` and the adapters check files with
 * it, and `embed-picture.ts` checks a student's picture with it before the browser opens it.
 */
import { MAX_PICTURE_CHARS, MAX_PICTURE_SIDE } from '../islands/labelit/model';

/** The plan's limits. The length and the side are Label it's own. */
export const EMBEDDED = { perSet: 25, chars: MAX_PICTURE_CHARS, side: MAX_PICTURE_SIDE } as const;

export interface PictureHeader {
  type: 'image/png' | 'image/jpeg' | 'image/webp' | 'image/gif';
  /** As stored, so before any turn a photo asks for. */
  width: number;
  height: number;
}

/** The byte at a place, or NaN past the end, so a picture cut short never matches anything. */
type Bytes = (at: number) => number;

const big = (b: Bytes, at: number) => b(at) * 256 + b(at + 1);
const little = (b: Bytes, at: number) => b(at) + b(at + 1) * 256;
const spells = (b: Bytes, at: number, word: string) => [...word].every((letter, i) => b(at + i) === letter.charCodeAt(0));

/** A JPEG is a row of parts, each with its length. The size is in the first "start of frame" part. */
function jpegSize(b: Bytes): [number, number] | undefined {
  let at = 2;
  while (b(at) === 0xff) {
    const marker = b(at + 1);
    if (marker === 0xff) at += 1;
    else if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) return [big(b, at + 7), big(b, at + 5)];
    else if (marker === 0xd9 || marker === 0xda) return undefined;
    else {
      const length = big(b, at + 2);
      if (!(length >= 2)) return undefined;
      at += 2 + length;
    }
  }
  return undefined;
}

function webpSize(b: Bytes): [number, number] | undefined {
  if (spells(b, 12, 'VP8X')) return [little(b, 24) + b(26) * 65536 + 1, little(b, 27) + b(29) * 65536 + 1];
  if (spells(b, 12, 'VP8 ')) return [little(b, 26) % 16384, little(b, 28) % 16384];
  if (spells(b, 12, 'VP8L') && b(20) === 0x2f) {
    return [(little(b, 21) % 16384) + 1, Math.floor(b(22) / 64) + b(23) * 4 + (b(24) % 16) * 1024 + 1];
  }
  return undefined;
}

/**
 * What a picture's first bytes say it is, whatever its name or declared type. Undefined for everything else: an SVG or a
 * web page (which can carry a script), a broken file, and a picture with no width or height.
 */
export function readPictureHeader(b: Bytes): PictureHeader | undefined {
  let type: PictureHeader['type'];
  let size: [number, number] | undefined;
  if (b(0) === 0x89 && spells(b, 1, 'PNG\r\n\u001a\n') && spells(b, 12, 'IHDR')) {
    type = 'image/png';
    size = [big(b, 16) * 65536 + big(b, 18), big(b, 20) * 65536 + big(b, 22)];
  } else if (b(0) === 0xff && b(1) === 0xd8) {
    type = 'image/jpeg';
    size = jpegSize(b);
  } else if (spells(b, 0, 'GIF87a') || spells(b, 0, 'GIF89a')) {
    type = 'image/gif';
    size = [little(b, 6), little(b, 8)];
  } else if (spells(b, 0, 'RIFF') && spells(b, 8, 'WEBP')) {
    type = 'image/webp';
    size = webpSize(b);
  } else return undefined;
  return size && size[0] > 0 && size[1] > 0 ? { type, width: size[0], height: size[1] } : undefined;
}

/** Is this meant to be a picture inside the file? Says nothing about whether it is a good one. */
export const isEmbedded = (path: unknown): path is string => typeof path === 'string' && path.startsWith('data:image/');

/** What is wrong with a picture inside a set, or undefined when it may be kept and shown. */
export function embeddedProblem(path: string): 'too-long' | 'not-a-picture' | 'too-large' | undefined {
  if (path.length > EMBEDDED.chars) return 'too-long';
  const start = /^data:image\/(?:png|jpeg|webp|gif);base64,/.exec(path)?.[0];
  if (start === undefined || /\s/.test(path)) return 'not-a-picture';
  let bytes: string;
  try {
    bytes = atob(path.slice(start.length));
  } catch {
    return 'not-a-picture';
  }
  // The declared type may be another of the four: Label it keeps the type a file's name gives, and browsers read the bytes.
  const header = readPictureHeader((at) => bytes.charCodeAt(at));
  if (!header) return 'not-a-picture';
  return Math.max(header.width, header.height) > EMBEDDED.side ? 'too-large' : undefined;
}
