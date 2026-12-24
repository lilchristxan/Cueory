/** Made-up pictures for the study set tests: every part a format asks for, in order, but no real picture data in them. */
const word = (text: string) => [...text].map((letter) => letter.charCodeAt(0));
const big = (n: number, bytes: number) => Array.from({ length: bytes }, (_, i) => Math.floor(n / 256 ** (bytes - 1 - i)) % 256);
const little = (n: number, bytes: number) => big(n, bytes).reverse();
/** Camera notes with a place in them, and a turn when `turn` is given. */
export const notes = (turn?: number) => [...word('MM'), 0, 42, 0, 0, 0, 8, 0, 1, ...(turn ? [1, 0x12, 0, 3, 0, 0, 0, 1, 0, turn, 0, 0] : [1, 0x0f, 0, 2, 0, 0, 0, 1, 0, 0, 0, 0]), 0, 0, 0, 0, ...word('SECRET')];

export const chunk = (type: string, data: number[]) => [...big(data.length, 4), ...word(type), ...data, 1, 2, 3, 4];
export const png = (w: number, h: number, extra: number[] = [], after: number[] = []) => [
  0x89, ...word('PNG\r\n\u001a\n'), ...chunk('IHDR', [...big(w, 4), ...big(h, 4), 8, 6, 0, 0, 0]), ...extra, ...chunk('IDAT', [7, 7]), ...chunk('IEND', []), ...after,
];
export const frame = (w: number, h: number, x = 0, y = 0) => [0x2c, ...little(x, 2), ...little(y, 2), ...little(w, 2), ...little(h, 2), 0, 2, 2, 7, 7, 0];
export const gif = (w: number, h: number, parts: number[] = frame(w, h), after: number[] = []) => [...word('GIF89a'), ...little(w, 2), ...little(h, 2), 0, 0, 0, ...parts, 0x3b, ...after];
export const gifNote = [0x21, 0xfe, 6, ...word('SECRET'), 0];
export const gifApp = (name: string, data: number[]) => [0x21, 0xff, 11, ...word(name), data.length, ...data, 0];
export const part = (marker: number, data: number[]) => [0xff, marker, ...big(data.length + 2, 2), ...data];
/** `before` goes between the start and the frame, as a photo's own notes do. */
export const jpeg = (w: number, h: number, before: number[] = [], after: number[] = [], sof = 0xc0) => [
  0xff, 0xd8, ...before, ...part(sof, [8, ...big(h, 2), ...big(w, 2), 3, 1, 17, 0, 2, 17, 1, 3, 17, 1]), ...part(0xda, [3, 1, 0, 2, 17, 3, 17, 0, 63, 0]),
  7, 0xff, 0, 7, 0xff, 0xd0, 7, 0xff, 0xd9, ...after,
];
export const photoNotes = (turn?: number) => part(0xe1, [...word('Exif'), 0, 0, ...notes(turn)]);
export const riffPart = (kind: string, data: number[]) => [...word(kind), ...little(data.length, 4), ...data, ...(data.length % 2 ? [0] : [])];
const riff = (...parts: number[][]) => [...word('RIFF'), ...little(parts.flat().length + 4, 4), ...word('WEBP'), ...parts.flat()];
const lossy = (w: number, h: number) => riffPart('VP8 ', [0, 0, 0, 0x9d, 0x01, 0x2a, ...little(w, 2), ...little(h, 2)]);
export const webp = (w: number, h: number) => riff(lossy(w, h));
export const webpExtended = (w: number, h: number, flags = 0, ...more: number[][]) => riff(riffPart('VP8X', [flags, 0, 0, 0, ...little(w - 1, 3), ...little(h - 1, 3)]), lossy(w, h), ...more);
export const webpLossless = (w: number, h: number) => riff(riffPart('VP8L', [0x2f, ...little((w - 1) + (h - 1) * 2 ** 14, 4)]));

export const address = (type: string, bytes: number[]) => `data:image/${type};base64,${btoa(String.fromCharCode(...bytes))}`;
export const bytesOf = (src: string) => [...atob(src.split(',')[1]!)].map((letter) => letter.charCodeAt(0));
export const pngAddress = (w: number, h: number) => address('png', png(w, h));

/** A whole small grey photo, 8 by 8 for each block, with the tables its pixels are written in. `scan` is its pixel data. */
export const realJpeg = (blocks: number, scan: number[], before: number[] = []) => [
  0xff, 0xd8, ...before, ...part(0xc4, [0, 1, ...Array<number>(15).fill(0), 0]), ...part(0xc4, [0x10, 1, ...Array<number>(15).fill(0), 0]),
  ...part(0xc0, [8, 0, 8, ...big(blocks * 8, 2), 1, 1, 17, 0]), ...part(0xda, [1, 1, 0, 0, 63, 0]), ...scan, 0xff, 0xd9,
];

/** The start of a colour profile with its name, as version 2 and version 4 profiles write it. */
export function profile(name: string, version = 2): number[] {
  const wide = [...name].flatMap((letter) => [0, letter.charCodeAt(0)]);
  const text = version === 2 ? [...word('desc'), 0, 0, 0, 0, ...big(name.length + 1, 4), ...word(name), 0] : [...word('mluc'), 0, 0, 0, 0, ...big(1, 4), ...big(12, 4), ...word('enUS'), ...big(wide.length, 4), ...big(28, 4), ...wide];
  return [...Array<number>(128).fill(0), ...big(1, 4), ...word('desc'), ...big(144, 4), ...big(text.length, 4), ...text];
}
export const jpegProfile = (data: number[]) => part(0xe2, [...word('ICC_PROFILE'), 0, 1, 1, ...data]);

const fixed = (value: number) => big((Math.round(value * 65536) + 2 ** 32) % 2 ** 32, 4);
/** The red, green and blue of a color profile, as its rows of numbers. */
export const SRGB = [[0.4361, 0.2225, 0.0139], [0.3851, 0.7169, 0.0971], [0.1431, 0.0606, 0.7141]];
export const DISPLAY_P3 = [[0.5151, 0.2412, -0.0011], [0.292, 0.6922, 0.0419], [0.1571, 0.0666, 0.7841]];
/** How bright each step is: the sRGB curve as a formula or as a table, or a plain power. */
export const CURVES = {
  formula: [...word('para'), 0, 0, 0, 0, 0, 3, 0, 0, ...[2.4, 1 / 1.055, 0.055 / 1.055, 1 / 12.92, 0.04045].flatMap(fixed)],
  /** As Chromium writes it into the pictures it draws. */
  chromium: [...word('para'), 0, 0, 0, 0, 0, 4, 0, 0, ...[0x26666, 0xf2a7, 0x0d59, 0x13d0, 0x0a5b, 0, 0].flatMap((value) => big(value, 4))],
  table: [...word('curv'), 0, 0, 0, 0, ...big(1024, 4), ...Array.from({ length: 1024 }, (_, i) => i / 1023).flatMap((x) => big(Math.round(65535 * (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)), 2))],
  power: [...word('curv'), 0, 0, 0, 0, ...big(1, 4), ...big(Math.round(2.2 * 256), 2)],
  straight: [...word('curv'), 0, 0, 0, 0, ...big(0, 4)],
};
/** A whole color profile that a browser reads. */
export function colorProfile(name: string, primaries: number[][], curve: number[] = CURVES.formula): number[] {
  const xyz = (row: number[]) => [...word('XYZ '), 0, 0, 0, 0, ...row.flatMap(fixed)];
  const tags: Array<[string, number[]]> = [
    ['desc', [...word('desc'), 0, 0, 0, 0, ...big(name.length + 1, 4), ...word(name), 0, ...Array<number>(78).fill(0)]],
    ['cprt', [...word('text'), 0, 0, 0, 0, ...word('none'), 0]], ['wtpt', xyz([0.9642, 1, 0.8249])],
    ['rXYZ', xyz(primaries[0]!)], ['gXYZ', xyz(primaries[1]!)], ['bXYZ', xyz(primaries[2]!)], ['rTRC', curve], ['gTRC', curve], ['bTRC', curve],
  ];
  const [table, data]: [number[], number[]] = [big(tags.length, 4), []];
  for (const [tag, value] of tags) {
    table.push(...word(tag), ...big(132 + tags.length * 12 + data.length, 4), ...big(value.length, 4));
    data.push(...value, ...Array<number>((4 - (value.length % 4)) % 4).fill(0));
  }
  const head = [...big(128 + table.length + data.length, 4), 0, 0, 0, 0, 2, 0x40, 0, 0, ...word('mntrRGB XYZ '), ...Array<number>(12).fill(0), ...word('acsp')];
  return [...head, ...Array<number>(28).fill(0), ...[0.9642, 1, 0.8249].flatMap(fixed), ...Array<number>(48).fill(0), ...table, ...data];
}
