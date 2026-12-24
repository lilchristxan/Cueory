/**
 * The rules for a picture kept inside a study set (docs/proposals/one-study-app.md, sections 3.6 and 3.7, plan P7c). Such a
 * picture is a data address in an asset's `path`. No browser needed here: `validate.ts` and the adapters check files with
 * it, and `embed-picture.ts` checks a student's picture with it before the browser opens it.
 *
 * A student may share a set, and a picture can say where and with what it was made. So a picture is read part by part, and
 * only the parts that draw it go into a set. Everything else is dropped: camera notes, words, colour profiles (which can
 * name a computer's screen), unknown parts and whatever follows the end. Of the camera notes only the turn stays. A picture in
 * other colors than plain sRGB is redrawn where a browser is at hand, and named where not.
 */
import { MAX_PICTURE_CHARS, MAX_PICTURE_SIDE } from '../islands/labelit/model';

/** The plan's limits. The length and the side are Label it's own. */
export const EMBEDDED = { perSet: 25, chars: MAX_PICTURE_CHARS, side: MAX_PICTURE_SIDE } as const;
/** Cleaning can make a picture a little longer: an end marker, a rewritten turn or a longer type name. */
const SPARE_CHARS = 32;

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
  /** It has a color profile that is not plain sRGB. `parts` leaves the profile out, so its colors change unless it is redrawn. */
  otherColors: boolean;
  /** A PNG's profile, which is packed: `otherColors` went by its name alone, and `hasOtherColors` can unpack it. */
  packedProfile?: Bytes;
  /** The end marker the file lacks. A browser leaves out the last rows of a JPEG without one. */
  missingEnd?: number[];
  /** It has more than one frame. */
  moves?: boolean;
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

/* ---------- Color profiles ---------- */

/** Names of plain sRGB, which is also how a browser shows a picture without a profile. Any other name counts as other colors. */
const isPlainName = (name: string): boolean => /^(sRGB|sRGB built-in|sRGB IEC61966.*)$/.test(name);
const latin = (b: Bytes): string => Array.from(b, (code) => String.fromCharCode(code)).join('');

/** The name a color profile gives itself, or '' when it has none that can be read. */
function profileName(b: Bytes): string {
  const count = Math.min(big4(b, 128), 100);
  for (let i = 0; i < count; i += 1) {
    const at = 132 + i * 12;
    if (word4(b, at) !== 'desc') continue;
    const text = b.subarray(big4(b, at + 4));
    // Version 2 writes plain letters, version 4 writes a list of languages with two bytes for each letter.
    if (word4(text, 0) === 'desc') return latin(text.subarray(12, 12 + Math.min(big4(text, 8), 100))).replace(/\0+$/, '');
    if (word4(text, 0) !== 'mluc') return '';
    const start = big4(text, 24);
    return latin(text.subarray(start, start + Math.min(big4(text, 20), 200)).filter((_, place) => place % 2 === 1));
  }
  return '';
}

/** The red, green and blue of sRGB in a color profile. */
const SRGB = { rXYZ: [0.4361, 0.2225, 0.0139], gXYZ: [0.3851, 0.7169, 0.0971], bXYZ: [0.1431, 0.0606, 0.7141] } as const;
const srgbCurve = (x: number) => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4);

/** How bright a profile makes a step from 0 to 1, or NaN when its curve is of a kind this does not know. */
function brightness(curve: Bytes, x: number): number {
  const fixed = (at: number) => (big4(curve, at) | 0) / 65536;
  const kind = big(curve, 8);
  if (word4(curve, 0) === 'para' && (kind === 3 || kind === 4)) {
    const [power, a, b, c, d] = [12, 16, 20, 24, 28].map(fixed) as [number, number, number, number, number];
    // The longer kind, which Chromium writes, can also raise each half.
    const [e, f] = kind === 4 ? [fixed(32), fixed(36)] : [0, 0];
    return x >= d ? (a * x + b) ** power + e : c * x + f;
  }
  if (word4(curve, 0) !== 'curv') return Number.NaN;
  const count = big4(curve, 8);
  if (count === 0) return x;
  if (count === 1) return x ** (big(curve, 12) / 256);
  const place = x * (count - 1);
  const [low, high] = [Math.floor(place), Math.ceil(place)].map((step) => big(curve, 12 + step * 2) / 65535) as [number, number];
  return low + (high - low) * (place % 1);
}

/** Does this profile mean plain sRGB? Its colors decide, and its name only when it lists none. */
function isPlainProfile(b: Bytes): boolean {
  const tags = new Map<string, Bytes>();
  const count = Math.min(big4(b, 128), 100);
  for (let i = 0; i < count; i += 1) tags.set(word4(b, 132 + i * 12), b.subarray(big4(b, 136 + i * 12)));
  if (!tags.has('rXYZ')) return isPlainName(profileName(b));
  // Tables for more exact colors, where there are any, come before the plain numbers.
  if (['A2B0', 'A2B1', 'A2B2'].some((tag) => tags.has(tag))) return false;
  return Object.entries(SRGB).every(([tag, row]) => {
    const [color, curve] = [tags.get(tag), tags.get(`${tag[0]}TRC`)];
    return color !== undefined && curve !== undefined && row.every((value, i) => Math.abs((big4(color, 8 + i * 4) | 0) / 65536 - value) < 0.003)
      && [0.05, 0.2, 0.4, 0.6, 0.8, 1].every((x) => Math.abs(brightness(curve, x) - srgbCurve(x)) < 0.001);
  });
}

/** Real profiles are far smaller. A small packed one can hold any amount. */
const PROFILE_MAX = 4_000_000;

/** `otherColors`, but with a PNG's profile unpacked, which a browser does only in its own time. By its name when it cannot. */
export async function hasOtherColors({ otherColors, packedProfile }: PictureFile): Promise<boolean> {
  if (!packedProfile) return otherColors;
  try {
    const reader = new Blob([Uint8Array.from(packedProfile)]).stream().pipeThrough(new DecompressionStream('deflate')).getReader();
    const pieces: Bytes[] = [];
    for (let size = 0; ;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > PROFILE_MAX) {
        void reader.cancel();
        return true;
      }
      pieces.push(value);
    }
    return !isPlainProfile(new Uint8Array(await new Blob(pieces as BlobPart[]).arrayBuffer()));
  } catch {
    return otherColors;
  }
}

/* ---------- One reader for each kind. Each ends at the picture's own end, and gives nothing for one cut short. ---------- */

/** What draws a PNG: its size, colours, see-through parts, pixels and frames. */
const PNG_PARTS = ['IHDR', 'PLTE', 'tRNS', 'gAMA', 'cHRM', 'sRGB', 'sBIT', 'cICP', 'acTL', 'fcTL', 'fdAT', 'IDAT', 'IEND'];

function readPng(b: Bytes): Found {
  if (word4(b, 12) !== 'IHDR') return undefined;
  const parts: Part[] = [b.subarray(0, 8)];
  let [turn, drawn, otherColors, moves] = [1, false, false, false];
  let packedProfile: Bytes | undefined;
  for (let at = 8; at + 12 <= b.length;) {
    const kind = word4(b, at + 4);
    const end = at + 12 + big4(b, at);
    if (end > b.length) return undefined;
    if (PNG_PARTS.includes(kind)) parts.push(b.subarray(at, end));
    else if (kind === 'eXIf') turn = readTurn(b.subarray(at + 8, end - 4));
    else if (kind === 'iCCP') {
      const name = latin(b.subarray(at + 8, Math.min(at + 88, end))).split('\0')[0]!;
      otherColors = !isPlainName(name);
      // After the name come its end and the way it is packed, a byte each.
      packedProfile = b.subarray(at + 10 + name.length, end - 4);
    }
    moves ||= kind === 'acTL' && big4(b, at + 8) > 1;
    drawn ||= kind === 'IDAT';
    if (kind === 'IEND') {
      if (turn > 1) {
        const notes = [...codes('eXIf'), ...turnNotes(turn)];
        // Right after the size, where every reader looks for it.
        parts.splice(2, 0, [0, 0, 0, notes.length - 4, ...notes, ...checkSum(notes)]);
      }
      return drawn ? { width: big4(b, 16), height: big4(b, 20), turn, parts, otherColors, moves, ...(packedProfile ? { packedProfile } : {}) } : undefined;
    }
    at = end;
  }
  return undefined;
}

interface Codes { counts: Part; first: number[]; offset: number[]; values: Bytes }

/** The table a JPEG's pixel codes are read with: how many codes there are of each length, and what each stands for. */
function codeTable(b: Bytes, at: number): Codes {
  const [first, offset, counts] = [[0], [0], [0, ...b.subarray(at, at + 16)]];
  for (let length = 1; length <= 16; length += 1) {
    first[length] = (first[length - 1]! + counts[length - 1]!) * 2;
    offset[length] = offset[length - 1]! + counts[length - 1]!;
  }
  return { counts, first, offset, values: b.subarray(at + 16) };
}

/**
 * Reads the codes of a JPEG's last scan, which ends at `to`, and says whether there is one for every pixel. Only for the
 * plain kind that cameras write: a "progressive" one is drawn in several rounds, and this cannot tell whether the last is whole.
 */
function hasEveryPixel(b: Bytes, starts: readonly number[], to: number): boolean {
  const tables = new Map<number, Codes>();
  const pieces = new Map<number, { across: number; down: number }>();
  const seen = new Set<number>();
  let [width, height, restart] = [0, 0, 0];
  for (const at of starts) {
    const marker = b[at + 1]!;
    const end = at + 2 + big(b, at + 2);
    if (marker === 0xc4) {
      for (let table = at + 4; table + 17 <= end;) {
        tables.set(b[table]!, codeTable(b, table + 1));
        table += 17 + b.subarray(table + 1, table + 17).reduce((sum, count) => sum + count, 0);
      }
    } else if (marker === 0xdd) restart = big(b, at + 4);
    else if (marker === 0xc0 || marker === 0xc1) {
      [height, width] = [big(b, at + 5), big(b, at + 7)];
      for (let i = 0; i < b[at + 9]!; i += 1) pieces.set(b[at + 10 + i * 3]!, { across: b[at + 11 + i * 3]! >> 4, down: b[at + 11 + i * 3]! & 15 });
    } else if (marker === 0xda) for (let i = 0; i < b[at + 4]!; i += 1) seen.add(b[at + 5 + i * 2]!);
  }
  if (pieces.size === 0 || [...pieces.keys()].some((id) => !seen.has(id))) return false;

  const scan = starts.at(-1)!;
  const most = { across: Math.max(...[...pieces.values()].map((p) => p.across)), down: Math.max(...[...pieces.values()].map((p) => p.down)) };
  const inScan = Array.from({ length: b[scan + 4]! }, (_, i) => {
    const table = b[scan + 6 + i * 2]!;
    return { piece: pieces.get(b[scan + 5 + i * 2]!), dc: tables.get(table >> 4), ac: tables.get(16 + (table & 15)) };
  });
  // One color at a time is stored in its own blocks; several take turns, in groups that cover the same place.
  const alone = inScan.length === 1 ? inScan[0]!.piece : undefined;
  const steps = (size: number, own: number | undefined, largest: number) =>
    own === undefined ? Math.ceil(size / (8 * largest)) : Math.ceil(Math.ceil((size * own) / largest) / 8);
  const groups = steps(width, alone?.across, most.across) * steps(height, alone?.down, most.down);
  const blocks = inScan.flatMap(({ piece, dc, ac }) => Array.from({ length: alone ? 1 : piece ? piece.across * piece.down : 1 }, () => ({ dc, ac })));
  if (!(groups > 0) || blocks.length === 0) return false;

  let at = scan + 2 + big(b, scan + 2);
  let [byte, left] = [0, 0];
  const bit = (): number => {
    if (left === 0) {
      if (at >= to || (b[at] === 0xff && b[at + 1] !== 0)) return -1;
      byte = b[at]!;
      at += byte === 0xff ? 2 : 1;
      left = 8;
    }
    left -= 1;
    return (byte >> left) & 1;
  };
  const skip = (bits: number): boolean => {
    for (let i = 0; i < bits; i += 1) if (bit() < 0) return false;
    return true;
  };
  const code = (table: Codes): number => {
    let value = 0;
    for (let length = 1; length <= 16; length += 1) {
      const next = bit();
      if (next < 0) return -1;
      value = value * 2 + next;
      const place = value - table.first[length]!;
      if (place < table.counts[length]!) return table.values[table.offset[length]! + place] ?? -1;
    }
    return -1;
  };
  for (let group = 0; group < groups; group += 1) {
    if (restart > 0 && group > 0 && group % restart === 0) {
      if (!(at + 1 < to && b[at] === 0xff && b[at + 1]! >= 0xd0 && b[at + 1]! <= 0xd7)) return false;
      at += 2;
      left = 0;
    }
    for (const { dc, ac } of blocks) {
      if (!dc || !ac) return false;
      const size = code(dc);
      if (size < 0 || !skip(size)) return false;
      for (let place = 1; place < 64; place += 1) {
        const next = code(ac);
        if (next < 0 || !skip(next & 15)) return false;
        if ((next & 15) === 0 && next !== 0xf0) break;
        place += next >> 4;
      }
    }
  }
  return true;
}

function readJpeg(b: Bytes): Found {
  const parts: Part[] = [b.subarray(0, 2)];
  let [turn, width, height, drawn, otherColors] = [0, 0, 0, false, false];
  /** Where each kept part starts, for a picture that has to be checked to its last pixel. */
  const starts: number[] = [];
  const whole = (missingEnd?: number[]): Found => {
    parts.push([0xff, 0xd9]);
    if (turn > 1) parts.splice(1, 0, [0xff, 0xe1, 0, 34, ...codes('Exif\0\0'), ...turnNotes(turn)]);
    return { width, height, turn: turn || 1, parts, otherColors, ...(missingEnd ? { missingEnd } : {}) };
  };
  for (let at = 2; b[at] === 0xff;) {
    const marker = b[at + 1]!;
    if (marker === 0xff) { at += 1; continue; }
    if (marker === 0xd9) return drawn ? whole() : undefined;
    const length = big(b, at + 2);
    let end = at + 2 + length;
    if (!(length >= 2) || end > b.length) return undefined;
    if (marker === 0xe1) {
      if (spells(b, at + 4, 'Exif\0\0')) turn ||= readTurn(b.subarray(at + 4, end));
    } else if (marker === 0xe2) {
      // A long profile comes in numbered pieces. One of plain sRGB fits in the first.
      if (spells(b, at + 4, 'ICC_PROFILE\0') && b[at + 16] === 1) otherColors = !isPlainProfile(b.subarray(at + 18, end));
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
      starts.push(at);
      parts.push(b.subarray(at, end));
      // It stops without an end marker, or in the middle of one. Fine when every pixel is there.
      if (marker === 0xda && end >= b.length - 1) return hasEveryPixel(b, starts, end) ? whole(end === b.length ? [0xff, 0xd9] : [0xd9]) : undefined;
    }
    at = end;
  }
  return undefined;
}

function readGif(b: Bytes): Found {
  let [width, height, frames] = [little(b, 6), little(b, 8), 0];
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
  while (at <= b.length) {
    // One that lacks only its end marker gets it: each part before it is known to be whole.
    if (at === b.length || b[at] === 0x3b) {
      parts.push([0x3b]);
      return frames > 0 ? { width, height, turn: 1, parts, otherColors: false, moves: frames > 1, ...(at === b.length ? { missingEnd: [0x3b] } : {}) } : undefined;
    }
    let end: number;
    if (b[at] === 0x2c) {
      width = Math.max(width, little(b, at + 1) + little(b, at + 5));
      height = Math.max(height, little(b, at + 3) + little(b, at + 7));
      end = skip(at + 11 + colors(b[at + 9]!));
      parts.push(b.subarray(at, end));
      frames += 1;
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
  let [turn, width, height, frames, extended, otherColors] = [1, 0, 0, 0, false, false];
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
        frames += 1;
      } else if (kind === 'VP8L' && b[start] === 0x2f) {
        const bits = little4(b, start + 1);
        grow((bits % 16384) + 1, (Math.floor(bits / 16384) % 16384) + 1);
        frames += 1;
      } else if (kind === 'ANMF' && !inFrame) {
        grow(little3(b, start) * 2 + little3(b, start + 6) + 1, little3(b, start + 3) * 2 + little3(b, start + 9) + 1);
        const inner = read(start + 16, end, true);
        if (!inner) return undefined;
        data = [b.subarray(start, start + 16), ...inner];
      } else if (kind !== 'ALPH' && !(kind === 'ANIM' && !inFrame)) {
        if (kind === 'EXIF') turn = readTurn(b.subarray(start, end));
        if (kind === 'ICCP') otherColors = !isPlainProfile(b.subarray(start, end));
        data = undefined;
      }
      // One by one: a frame can hold more parts than one call takes arguments.
      if (data) for (const part of sized(kind, data)) kept.push(part);
      at = end + ((end - start) % 2);
    }
    return kept;
  };
  const kept = read(12, last, false);
  if (!kept || frames === 0) return undefined;
  if (!extended) turn = 1;
  if (turn > 1) {
    const mark = kept.findIndex((part) => word4(Uint8Array.from(part), 0) === 'VP8X') + 1;
    kept[mark] = [kept[mark]![0]! | 0x08, ...Array.from(kept[mark]!).slice(1)];
    kept.push(...sized('EXIF', [turnNotes(turn)]));
  }
  return { width, height, turn, otherColors, moves: frames > 1, parts: sized('RIFF', [codes('WEBP'), ...kept]) };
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
    const letters = atob(path.slice(start.length));
    const bytes = new Uint8Array(letters.length);
    for (let i = 0; i < letters.length; i += 1) bytes[i] = letters.charCodeAt(i);
    return readPicture(bytes);
  } catch {
    return undefined;
  }
}

/**
 * A picture's data address with nothing but the picture in it, and whether that takes other colors than sRGB away from it.
 * Undefined when it is not a whole picture. One that is clean already comes back the same.
 */
export function cleanPicture(path: string): { path: string; otherColors: boolean } | undefined {
  const picture = readAddress(path);
  if (!picture) return undefined;
  const pieces: string[] = [];
  for (const part of picture.parts) {
    const bytes = Uint8Array.from(part);
    // In short runs, because a call takes only so many arguments.
    for (let at = 0; at < bytes.length; at += 8192) pieces.push(String.fromCharCode(...bytes.subarray(at, at + 8192)));
  }
  return { path: `data:${picture.type};base64,${btoa(pieces.join(''))}`, otherColors: picture.otherColors };
}

/** What is wrong with a picture inside a set and the size recorded for it, or undefined when it may be kept and shown. */
export function embeddedProblem(path: string, width: unknown, height: unknown): 'too-long' | 'not-a-picture' | 'too-large' | 'wrong-size' | undefined {
  if (path.length > EMBEDDED.chars + SPARE_CHARS) return 'too-long';
  const picture = readAddress(path);
  if (!picture) return 'not-a-picture';
  if (Math.max(picture.width, picture.height) > EMBEDDED.side) return 'too-large';
  if (width === picture.width && height === picture.height && picture.turn < 5) return undefined;
  const turned = picture.turn >= 5 && width === picture.height && height === picture.width;
  // Not every browser follows a turn in a PNG or a WebP, so either size can be the one the student saw.
  const asStored = picture.type !== 'image/jpeg' && width === picture.width && height === picture.height;
  return turned || asStored ? undefined : 'wrong-size';
}
