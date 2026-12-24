/**
 * The rules for a picture kept inside a study set (docs/proposals/one-study-app.md, sections 3.6 and 3.7, plan P7c). Such a
 * picture is a data address in an asset's `path`. No browser needed here: `validate.ts` and the adapters check files with
 * it, and `embed-picture.ts` checks a student's picture with it before the browser opens it.
 *
 * A student may share a set, and a picture can say where and with what it was made. So a picture is read part by part, and
 * only the parts that draw it go into a set. Everything else is dropped: camera notes, words, colour profiles (which can
 * name a computer's screen), unknown parts and whatever follows the end. Of the camera notes only the turn stays.
 */
import { MAX_PICTURE_CHARS, MAX_PICTURE_SIDE } from '../islands/labelit/model';

/** The plan's limits. The length and the side are Label it's own. */
export const EMBEDDED = { perSet: 25, chars: MAX_PICTURE_CHARS, side: MAX_PICTURE_SIDE } as const;

type Bytes = Uint8Array;
type Part = ArrayLike<number>;

export interface PictureFile {
  type: 'image/png' | 'image/jpeg' | 'image/webp' | 'image/gif';
  /** As stored, so before any turn. For a GIF, large enough for its screen and every frame. */
  width: number;
  height: number;
  /** How a camera asks for the picture to be shown: 1 is as stored, and 5 to 8 swap its width and height. */
  turn: number;
  /** The picture with nothing but the picture in it. */
  parts: Part[];
}

type Found = Omit<PictureFile, 'type'> | undefined;

const big = (b: Bytes, at: number) => b[at]! * 256 + b[at + 1]!;
const big4 = (b: Bytes, at: number) => big(b, at) * 65536 + big(b, at + 2);
const little = (b: Bytes, at: number) => b[at]! + b[at + 1]! * 256;
const little3 = (b: Bytes, at: number) => little(b, at) + b[at + 2]! * 65536;
const little4 = (b: Bytes, at: number) => little(b, at) + little(b, at + 2) * 65536;
const codes = (word: string) => [...word].map((letter) => letter.charCodeAt(0));
const word4 = (b: Bytes, at: number) => String.fromCharCode(...b.subarray(at, at + 4));
const spells = (b: Bytes, at: number, word: string) => codes(word).every((code, i) => b[at + i] === code);

/* ---------- Camera notes ---------- */

/** The turn in a block of camera notes, or 1. */
function readTurn(notes: Bytes): number {
  const b = spells(notes, 0, 'Exif\0\0') ? notes.subarray(6) : notes;
  const [two, four] = spells(b, 0, 'MM') ? [big, big4] : spells(b, 0, 'II') ? [little, little4] : [];
  if (!two || !four) return 1;
  const start = four(b, 4);
  const count = two(b, start);
  for (let i = 0; i < count && start + 14 + i * 12 <= b.length; i += 1) {
    const at = start + 2 + i * 12;
    if (two(b, at) !== 0x0112) continue;
    const turn = two(b, at + 8);
    return turn >= 1 && turn <= 8 ? turn : 1;
  }
  return 1;
}

/** Camera notes that say the turn and nothing else. */
const turnNotes = (turn: number): number[] => [0x4d, 0x4d, 0, 42, 0, 0, 0, 8, 0, 1, 1, 0x12, 0, 3, 0, 0, 0, 1, 0, turn, 0, 0, 0, 0, 0, 0];

/** The check sum of a PNG part. */
function checkSum(bytes: number[]): number[] {
  let sum = 0xffffffff;
  for (const byte of bytes) {
    sum ^= byte;
    for (let bit = 0; bit < 8; bit += 1) sum = sum & 1 ? (sum >>> 1) ^ 0xedb88320 : sum >>> 1;
  }
  sum = ~sum;
  return [sum >>> 24, (sum >>> 16) & 255, (sum >>> 8) & 255, sum & 255];
}

/* ---------- One reader for each kind. Each ends at the picture's own end, and gives nothing for one cut short. ---------- */

/** What draws a PNG: its size, colours, see-through parts, pixels and frames. */
const PNG_PARTS = ['IHDR', 'PLTE', 'tRNS', 'gAMA', 'cHRM', 'sRGB', 'sBIT', 'cICP', 'acTL', 'fcTL', 'fdAT', 'IDAT', 'IEND'];

function readPng(b: Bytes): Found {
  if (word4(b, 12) !== 'IHDR') return undefined;
  const parts: Part[] = [b.subarray(0, 8)];
  let [turn, drawn] = [1, false];
  for (let at = 8; at + 12 <= b.length;) {
    const kind = word4(b, at + 4);
    const end = at + 12 + big4(b, at);
    if (end > b.length) return undefined;
    if (PNG_PARTS.includes(kind)) parts.push(b.subarray(at, end));
    else if (kind === 'eXIf') turn = readTurn(b.subarray(at + 8, end - 4));
    drawn ||= kind === 'IDAT';
    if (kind === 'IEND') {
      if (turn > 1) {
        const notes = [...codes('eXIf'), ...turnNotes(turn)];
        // Right after the size, where every reader looks for it.
        parts.splice(2, 0, [0, 0, 0, notes.length - 4, ...notes, ...checkSum(notes)]);
      }
      return drawn ? { width: big4(b, 16), height: big4(b, 20), turn, parts } : undefined;
    }
    at = end;
  }
  return undefined;
}

function readJpeg(b: Bytes): Found {
  const parts: Part[] = [b.subarray(0, 2)];
  let [turn, width, height, drawn] = [0, 0, 0, false];
  for (let at = 2; b[at] === 0xff;) {
    const marker = b[at + 1]!;
    if (marker === 0xff) { at += 1; continue; }
    if (marker === 0xd9) {
      parts.push(b.subarray(at, at + 2));
      if (turn > 1) parts.splice(1, 0, [0xff, 0xe1, 0, 34, ...codes('Exif\0\0'), ...turnNotes(turn)]);
      return drawn ? { width, height, turn: turn || 1, parts } : undefined;
    }
    const length = big(b, at + 2);
    let end = at + 2 + length;
    if (!(length >= 2) || end > b.length) return undefined;
    if (marker === 0xe1) {
      if (spells(b, at + 4, 'Exif\0\0')) turn ||= readTurn(b.subarray(at + 4, end));
    } else if (marker === 0xe0) {
      // The first 14 bytes say how to read the colours. A small second picture can follow them.
      if (length >= 16 && spells(b, at + 4, 'JFIF\0')) parts.push([0xff, 0xe0, 0, 16, ...b.subarray(at + 4, at + 16), 0, 0]);
    } else if (marker === 0xee) {
      if (length >= 14 && spells(b, at + 4, 'Adobe')) parts.push([0xff, 0xee, 0, 14, ...b.subarray(at + 4, at + 16)]);
    } else if (marker >= 0xc0 && marker <= 0xdf) {
      if (marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
        height = Math.max(height, big(b, at + 5));
        width = Math.max(width, big(b, at + 7));
      }
      if (marker === 0xda) {
        // The pixels follow, up to the next marker that is not part of them.
        while (end < b.length && !(b[end] === 0xff && b[end + 1] !== 0 && !(b[end + 1]! >= 0xd0 && b[end + 1]! <= 0xd7))) end += 1;
        drawn = true;
      }
      parts.push(b.subarray(at, end));
    }
    at = end;
  }
  return undefined;
}

function readGif(b: Bytes): Found {
  let [width, height, drawn] = [little(b, 6), little(b, 8), false];
  if (!width || !height) return undefined;
  const colors = (flags: number) => (flags & 0x80 ? 3 * 2 ** ((flags & 7) + 1) : 0);
  /** Where a row of blocks, each with its length, ends. */
  const skip = (from: number) => {
    let at = from;
    while (b[at]! > 0) at += b[at]! + 1;
    return at + 1;
  };
  let at = 13 + colors(b[10]!);
  const parts: Part[] = [b.subarray(0, at)];
  while (at < b.length) {
    if (b[at] === 0x3b) {
      parts.push([0x3b]);
      return drawn ? { width, height, turn: 1, parts } : undefined;
    }
    let end: number;
    if (b[at] === 0x2c) {
      width = Math.max(width, little(b, at + 1) + little(b, at + 5));
      height = Math.max(height, little(b, at + 3) + little(b, at + 7));
      end = skip(at + 11 + colors(b[at + 9]!));
      parts.push(b.subarray(at, end));
      drawn = true;
    } else if (b[at] === 0x21) {
      end = skip(at + 2);
      // How long a frame stays, and how often the frames repeat. Any other extra is words or notes.
      if (b[at + 1] === 0xf9 && b[at + 2] === 4) parts.push([...b.subarray(at, at + 7), 0]);
      else if (b[at + 1] === 0xff && spells(b, at + 3, 'NETSCAPE2.0') && b[at + 14] === 3) parts.push([...b.subarray(at, at + 18), 0]);
    } else return undefined;
    if (end > b.length) return undefined;
    at = end;
  }
  return undefined;
}

function readWebp(b: Bytes): Found {
  const last = 8 + little4(b, 4);
  if (!(last <= b.length)) return undefined;
  let [turn, width, height, drawn, extended] = [1, 0, 0, false, false];
  const grow = (w: number, h: number) => { width = Math.max(width, w); height = Math.max(height, h); };
  const sized = (kind: string, data: Part[]): Part[] => {
    const length = data.reduce((sum, part) => sum + part.length, 0);
    return [[...codes(kind), length & 255, (length >> 8) & 255, (length >> 16) & 255, length >>> 24], ...data, ...(length % 2 ? [[0]] : [])];
  };
  /** The parts that draw, or undefined when one runs past the end. A frame holds parts of its own. */
  const read = (from: number, to: number, inFrame: boolean): Part[] | undefined => {
    const kept: Part[] = [];
    for (let at = from; at < to;) {
      const kind = word4(b, at);
      const start = at + 8;
      const end = start + little4(b, at + 4);
      if (!(end <= to)) return undefined;
      let data: Part[] | undefined = [b.subarray(start, end)];
      if (kind === 'VP8X' && !inFrame) {
        grow(little3(b, start + 4) + 1, little3(b, start + 7) + 1);
        extended = true;
        // Only "see-through" and "moving" stay: the other marks point to parts that are dropped.
        data = [[b[start]! & 0x12, 0, 0, 0, ...b.subarray(start + 4, start + 10)]];
      } else if (kind === 'VP8 ') {
        grow(little(b, start + 6) % 16384, little(b, start + 8) % 16384);
        drawn = true;
      } else if (kind === 'VP8L' && b[start] === 0x2f) {
        const bits = little4(b, start + 1);
        grow((bits % 16384) + 1, (Math.floor(bits / 16384) % 16384) + 1);
        drawn = true;
      } else if (kind === 'ANMF' && !inFrame) {
        grow(little3(b, start) * 2 + little3(b, start + 6) + 1, little3(b, start + 3) * 2 + little3(b, start + 9) + 1);
        const inner = read(start + 16, end, true);
        if (!inner) return undefined;
        data = [b.subarray(start, start + 16), ...inner];
      } else if (kind !== 'ALPH' && !(kind === 'ANIM' && !inFrame)) {
        if (kind === 'EXIF') turn = readTurn(b.subarray(start, end));
        data = undefined;
      }
      if (data) kept.push(...sized(kind, data));
      at = end + ((end - start) % 2);
    }
    return kept;
  };
  const kept = read(12, last, false);
  if (!kept || !drawn) return undefined;
  if (!extended) turn = 1;
  if (turn > 1) {
    const mark = kept.findIndex((part) => word4(Uint8Array.from(part), 0) === 'VP8X') + 1;
    kept[mark] = [kept[mark]![0]! | 0x08, ...Array.from(kept[mark]!).slice(1)];
    kept.push(...sized('EXIF', [turnNotes(turn)]));
  }
  return { width, height, turn, parts: sized('RIFF', [codes('WEBP'), ...kept]) };
}

/**
 * Reads a whole picture from its bytes, whatever its name or declared type. Undefined for everything else: an SVG or a web
 * page (which can carry a script), a damaged file, one cut short, and a picture with no width or height.
 */
export function readPicture(b: Bytes): PictureFile | undefined {
  const [type, read] = b[0] === 0x89 && spells(b, 1, 'PNG\r\n\u001a\n') ? ['image/png', readPng] as const
    : b[0] === 0xff && b[1] === 0xd8 ? ['image/jpeg', readJpeg] as const
      : spells(b, 0, 'GIF87a') || spells(b, 0, 'GIF89a') ? ['image/gif', readGif] as const
        : spells(b, 0, 'RIFF') && spells(b, 8, 'WEBP') ? ['image/webp', readWebp] as const : [];
  const found = read?.(b);
  return type && found && found.width > 0 && found.height > 0 ? { type, ...found } : undefined;
}

/* ---------- Pictures as data addresses ---------- */

/** Is this meant to be a picture inside the file? Says nothing about whether it is a good one. */
export const isEmbedded = (path: unknown): path is string => typeof path === 'string' && path.startsWith('data:image/');

function readAddress(path: string): PictureFile | undefined {
  const start = /^data:image\/(?:png|jpeg|webp|gif);base64,/.exec(path)?.[0];
  if (start === undefined || /\s/.test(path)) return undefined;
  try {
    // The declared type may be another of the four: Label it keeps the type a file's name gives, and browsers read the bytes.
    return readPicture(Uint8Array.from(atob(path.slice(start.length)), (letter) => letter.charCodeAt(0)));
  } catch {
    return undefined;
  }
}

/** A picture's data address with nothing but the picture in it, or undefined when it is not a whole picture. */
export function cleanPicture(path: string): string | undefined {
  const picture = readAddress(path);
  if (!picture) return undefined;
  const pieces: string[] = [];
  for (const part of picture.parts) {
    // In short runs, because a call takes only so many arguments.
    for (let at = 0; at < part.length; at += 8192) pieces.push(String.fromCharCode(...Array.prototype.slice.call(part, at, at + 8192) as number[]));
  }
  return `data:${picture.type};base64,${btoa(pieces.join(''))}`;
}

/** What is wrong with a picture inside a set and the size recorded for it, or undefined when it may be kept and shown. */
export function embeddedProblem(path: string, width: unknown, height: unknown): 'too-long' | 'not-a-picture' | 'too-large' | 'wrong-size' | undefined {
  if (path.length > EMBEDDED.chars) return 'too-long';
  const picture = readAddress(path);
  if (!picture) return 'not-a-picture';
  if (Math.max(picture.width, picture.height) > EMBEDDED.side) return 'too-large';
  if (width === picture.width && height === picture.height && picture.turn < 5) return undefined;
  const turned = picture.turn >= 5 && width === picture.height && height === picture.width;
  // Not every browser follows a turn in a PNG or a WebP, so either size can be the one the student saw.
  const asStored = picture.type !== 'image/jpeg' && width === picture.width && height === picture.height;
  return turned || asStored ? undefined : 'wrong-size';
}
