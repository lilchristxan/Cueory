/** Made-up picture headers for the study set tests: the right first bytes for a size, and no picture behind them. */
const word = (text: string) => [...text].map((letter) => letter.charCodeAt(0));
const big = (n: number, bytes: number) => Array.from({ length: bytes }, (_, i) => Math.floor(n / 256 ** (bytes - 1 - i)) % 256);
const little = (n: number, bytes: number) => big(n, bytes).reverse();

export const png = (w: number, h: number) => [0x89, ...word('PNG\r\n\u001a\n'), ...big(13, 4), ...word('IHDR'), ...big(w, 4), ...big(h, 4), 8, 6, 0, 0, 0];
export const gif = (w: number, h: number) => [...word('GIF89a'), ...little(w, 2), ...little(h, 2), 0, 0, 0];
/** `before` goes between the start and the frame, as a photo's own notes do. */
export const jpeg = (w: number, h: number, before: number[] = [], frame = 0xc0) =>
  [0xff, 0xd8, ...before, 0xff, frame, ...big(17, 2), 8, ...big(h, 2), ...big(w, 2), 3];
export const part = (marker: number, length: number) => [0xff, marker, ...big(length + 2, 2), ...Array<number>(length).fill(0)];
const riff = (kind: string, rest: number[]) => [...word('RIFF'), 0, 0, 0, 0, ...word('WEBP'), ...word(kind), 0, 0, 0, 0, ...rest];
export const webp = (w: number, h: number) => riff('VP8 ', [0, 0, 0, 0x9d, 0x01, 0x2a, ...little(w, 2), ...little(h, 2)]);
export const webpExtended = (w: number, h: number) => riff('VP8X', [0, 0, 0, 0, ...little(w - 1, 3), ...little(h - 1, 3)]);
export const webpLossless = (w: number, h: number) => riff('VP8L', [0x2f, ...little((w - 1) + (h - 1) * 2 ** 14, 4)]);

export const address = (type: string, bytes: number[]) => `data:image/${type};base64,${btoa(String.fromCharCode(...bytes))}`;
export const pngAddress = (w: number, h: number) => address('png', png(w, h));
