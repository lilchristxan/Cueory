import { expect, test, type Page } from '@playwright/test';
import { build } from 'esbuild';
import type { Shape } from '../../src/islands/labelit/model';
import { boardToSet, setToBoards } from '../../src/study-set/adapters/labelit';
import type { Embedded } from '../../src/study-set/embed-picture';
import { validate } from '../../src/study-set/validate';

/**
 * A student's own picture put into a study set (docs/proposals/one-study-app.md, plan P7c). No screen offers this yet, so
 * the real code is loaded into the Label it page, under that page's own security policy. Every picture is made here.
 */
type Tools = {
  embedPicture: (file: Blob, about: { id: string; alt?: string }) => Promise<Embedded>;
};
type Kind = 'image/png' | 'image/jpeg' | 'image/webp';
interface Drawing {
  type: Kind;
  width: number;
  height: number;
  /** The turn a camera writes into a photo: 6 means "show it turned a quarter to the right". */
  turn?: number;
  noise?: boolean;
}

let code = '';
test.beforeAll(async () => {
  const result = await build({
    stdin: { contents: "export { embedPicture } from './src/study-set/embed-picture.ts';", resolveDir: process.cwd(), loader: 'ts' },
    bundle: true, write: false, format: 'iife', globalName: 'pictureTools', platform: 'browser', logLevel: 'silent',
  });
  code = result.outputFiles[0]!.text;
});

test.beforeEach(async ({ page }) => {
  test.skip(!['phone', 'desktop', 'webkit-phone', 'webkit-desktop', 'firefox-desktop'].includes(test.info().project.name), 'One phone and one desktop are enough');
  await page.addInitScript({ content: `${code}\nwindow.pictureTools = pictureTools;` });
  await page.goto('/learn/study-skills/label-it');
  await expect(page.getByTestId('card-count')).toHaveText('4 cards');
});

/** Draws red, green, blue and yellow quarters (left to right, top to bottom) and puts the picture into a set. */
const embedDrawing = (page: Page, drawing: Drawing) => page.evaluate(async ({ type, width, height, turn, noise }) => {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d')!;
  ['rgb(255,0,0)', 'rgb(0,255,0)', 'rgb(0,0,255)', 'rgb(255,255,0)'].forEach((color, i) => {
    context.fillStyle = color;
    context.fillRect((i % 2) * width / 2, Math.floor(i / 2) * height / 2, width / 2, height / 2);
  });
  if (noise) {
    const pixels = context.createImageData(width, height);
    let seed = 1;
    for (let i = 0; i < pixels.data.length; i += 1) {
      seed = (seed * 48271) % 2147483647;
      pixels.data[i] = i % 4 === 3 ? 255 : seed % 256;
    }
    context.putImageData(pixels, 0, 0);
  }
  const blob = await new Promise<Blob>((done) => canvas.toBlob((made) => done(made!), type, 0.95));
  let bytes = new Uint8Array(await blob.arrayBuffer());
  if (turn) {
    // One EXIF note, "orientation", right after the first two bytes, as a camera writes it.
    const note = [0xff, 0xe1, 0, 34, 0x45, 0x78, 0x69, 0x66, 0, 0, 0x4d, 0x4d, 0, 42, 0, 0, 0, 8, 0, 1, 0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, turn, 0, 0, 0, 0, 0, 0];
    bytes = new Uint8Array([...bytes.slice(0, 2), ...note, ...bytes.slice(2)]);
  }
  const { embedPicture } = (window as unknown as { pictureTools: Tools }).pictureTools;
  return { made: blob.type, size: bytes.length, result: await embedPicture(new File([bytes], 'mine', { type }), { id: 'own', alt: 'Four colours' }) };
}, drawing);

const embedBytes = (page: Page, bytes: number[], type: string) => page.evaluate(async ([data, kind]) => {
  const { embedPicture } = (window as unknown as { pictureTools: Tools }).pictureTools;
  return embedPicture(new File([new Uint8Array(data as number[])], 'mine', { type: kind as string }), { id: 'own' });
}, [bytes, type] as const);

/** The colours of a kept picture at places given in shares of it, as red, green, blue, yellow or other. */
const colorsAt = (page: Page, src: string, places: Array<[number, number]>) => page.evaluate(async ([address, at]) => {
  const image = new Image();
  image.src = address as string;
  await image.decode();
  const canvas = document.createElement('canvas');
  canvas.width = image.naturalWidth;
  canvas.height = image.naturalHeight;
  const context = canvas.getContext('2d')!;
  context.drawImage(image, 0, 0);
  const names: Record<string, string> = { '100': 'red', '010': 'green', '001': 'blue', '110': 'yellow' };
  return (at as Array<[number, number]>).map(([x, y]) => {
    const rgb = context.getImageData(Math.floor(x * canvas.width), Math.floor(y * canvas.height), 1, 1).data;
    return names[[rgb[0]!, rgb[1]!, rgb[2]!].map((part) => (part > 200 ? 1 : part < 55 ? 0 : 'x')).join('')] ?? 'other';
  });
}, [src, places] as const);

const good = (result: Embedded) => {
  if (!result.ok) throw new Error(result.message);
  return result.asset;
};
const mask = (id: string, x: number, y: number): Shape => ({ id, kind: 'rect', x, y, w: 0.1, h: 0.1 });
/** Just inside each quarter, close to where they meet: a picture that is off by more than a few pixels gives a wrong colour. */
const masks = [mask('one', 0.395, 0.395), mask('two', 0.505, 0.395), mask('three', 0.395, 0.505), mask('four', 0.505, 0.505)];
const NEAR_MIDDLE: Array<[number, number]> = [[0.49, 0.49], [0.51, 0.49], [0.49, 0.51], [0.51, 0.51]];
const UPRIGHT = ['red', 'green', 'blue', 'yellow'];

/** Saves a board with this picture and opens it again. */
function throughSet(result: Embedded) {
  const { path: src, alt, width, height, credit } = good(result);
  const picture = { src, alt, width, height, credit };
  const { set } = boardToSet({ id: 'board', picture, shapes: masks, mode: 'all', header: '', extra: '', answers: {} }, { id: 'set-own-picture', now: '2026-12-18T17:00:00Z' });
  expect(validate(set)).toEqual([]);
  const { boards, leftOut } = setToBoards(JSON.parse(JSON.stringify(set)));
  expect(leftOut).toEqual([]);
  expect(boards[0]!.picture).toEqual(picture);
  expect(boards[0]!.shapes).toEqual(masks);
  return boards[0]!;
}

test('scales a large picture to 1280, and masks keep their places through a set', async ({ page }) => {
  for (const [width, height, size] of [[2600, 1300, [1280, 640]], [1000, 3000, [427, 1280]]] as const) {
    for (const type of ['image/png', 'image/jpeg'] as const) {
      const { result } = await embedDrawing(page, { type, width, height });
      const { picture } = throughSet(result);
      expect([picture.width, picture.height]).toEqual(size);
      expect(await colorsAt(page, picture.src, NEAR_MIDDLE)).toEqual(UPRIGHT);
    }
  }
});

test('a turned photo stands upright, large or small, and carries no camera notes', async ({ page }) => {
  for (const [width, height, size] of [[2000, 1000, [640, 1280]], [400, 200, [200, 400]]] as const) {
    const { result } = await embedDrawing(page, { type: 'image/jpeg', width, height, turn: 6 });
    const { picture } = throughSet(result);
    expect([picture.width, picture.height]).toEqual(size);
    expect(await colorsAt(page, picture.src, NEAR_MIDDLE)).toEqual(['blue', 'red', 'yellow', 'green']);
    expect(Buffer.from(picture.src.split(',')[1]!, 'base64').includes('Exif')).toBe(false);
  }
});

test('a small drawing is kept exactly, and a picture with the wrong type gets its real one', async ({ page }) => {
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
  for (const type of ['image/png', 'image/jpeg', '']) {
    expect(good(await embedBytes(page, [...png], type))).toMatchObject({ path: `data:image/png;base64,${png.toString('base64')}`, width: 1, height: 1 });
  }
});

test('a very detailed picture ends inside the length limit or with a message', async ({ page }) => {
  const { result, size } = await embedDrawing(page, { type: 'image/jpeg', width: 1600, height: 1600, noise: true });
  expect(size).toBeGreaterThan(1_500_000);
  if (result.ok) expect(result.asset.path.length).toBeLessThanOrEqual(2_000_000);
  else expect(result.problem).toBe('size');
});

test('bad pictures get a plain message, and nothing runs', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('dialog', (dialog) => { errors.push('dialog'); void dialog.dismiss(); });
  const text = (words: string) => [...Buffer.from(words)];
  const pngOf = (width: number, height: number) => {
    const bytes = Buffer.from('89504e470d0a1a0a0000000d49484452000000000000000008060000000000000000000000', 'hex');
    bytes.writeUInt32BE(width, 16);
    bytes.writeUInt32BE(height, 20);
    return [...bytes];
  };
  const svg = text('<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9" onload="alert(1)"><script>alert(1)</script></svg>');
  const TYPE = 'Choose a PNG, JPEG, WebP or GIF picture.';
  const OPEN = 'That picture could not be opened.';
  const cases: Array<[string, number[], string, string]> = [
    ['empty', [], 'image/png', 'That file is empty.'],
    ['svg', svg, 'image/svg+xml', TYPE],
    ['svg named as a png', svg, 'image/png', TYPE],
    ['text', text('hello'), 'text/plain', TYPE],
    ['broken', text('not a picture'), 'image/jpeg', OPEN],
    ['a header and nothing behind it', pngOf(10, 10), 'image/png', OPEN],
    ['no width', pngOf(0, 10), 'image/png', OPEN],
    ['billions of pixels', pngOf(60_000, 60_000), 'image/png', 'That picture is too large. Choose one with smaller dimensions.'],
  ];
  for (const [name, bytes, type, message] of cases) expect(await embedBytes(page, bytes, type), name).toMatchObject({ ok: false, message });
  const big = await page.evaluate(() => (window as unknown as { pictureTools: Tools }).pictureTools.embedPicture(new File([new Uint8Array(10_000_001)], 'a.png', { type: 'image/png' }), { id: 'own' }));
  expect(big).toMatchObject({ ok: false, message: 'Choose a picture under 10 MB.' });
  expect(errors).toEqual([]);
});

test('nothing is sent or stored', async ({ page }) => {
  // The policy blocks what it must, and a blocked request would still be tried: both would show up here.
  const seen: string[] = [];
  page.on('request', (request) => { if (!request.url().startsWith('data:')) seen.push(request.url()); });
  page.on('console', (message) => { if (/content security policy/i.test(message.text())) seen.push(message.text()); });
  const stored = () => page.evaluate(async () => JSON.stringify([{ ...localStorage }, { ...sessionStorage }, document.cookie, (await indexedDB.databases()).map(({ name }) => name), await caches.keys()]));
  const before = await stored();
  good((await embedDrawing(page, { type: 'image/jpeg', width: 2000, height: 1000 })).result);
  expect(await stored()).toBe(before);
  expect(seen).toEqual([]);
});
