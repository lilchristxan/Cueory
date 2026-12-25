import { readFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import type { Quiz } from '../../src/islands/practicequiz/quiz';
import { exportFiles } from '../../src/study-set/exporter';
import { readSource } from '../../src/study-set/importer';
import { MAX_FILE_BYTES } from '../../src/study-set/json';
import { EMBEDDED } from '../../src/study-set/picture';
import { toolFor } from '../../src/study-set/tools';
import type { Asset } from '../../src/study-set/types';
import { validate } from '../../src/study-set/validate';

const TS = '2026-12-24T00:00:00Z';
const INFO = { id: 'quiz-pic-set', now: TS };

const CRC_TABLE = new Uint32Array(256);
for (let n = 0; n < 256; n += 1) {
  let c = n;
  for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  CRC_TABLE[n] = c >>> 0;
}

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) c = CRC_TABLE[(c ^ buf[i]!) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const t = Buffer.from(type, 'ascii');
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([t, data])), 0);
  return Buffer.concat([len, t, data, crc]);
}

function buildPngDataUrl(width: number, height: number, seed: number, level: 0 | 6 = 6): string {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  const row = Buffer.alloc(1 + width * 3, seed & 0xff);
  row[0] = 0;
  const raw = Buffer.concat(Array.from({ length: height }, () => row));
  const idat = deflateSync(raw, { level });
  const png = Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
  return `data:image/png;base64,${png.toString('base64')}`;
}

function makeQuestionWithPic(index: number, path = buildPngDataUrl(2, 2, index), width = 2, height = 2) {
  const asset: Asset = { id: `img-q${index}`, kind: 'image', path, alt: '', width, height, credit: '' };
  return {
    id: `q${index}`,
    text: `Fruit question ${index}`,
    explanation: '',
    image: path,
    imageWidth: width,
    imageHeight: height,
    asset,
    choices: [
      { id: `c${index}a`, text: 'Apple', correct: true },
      { id: `c${index}b`, text: 'Pear', correct: false },
    ],
  };
}

describe('practice quiz pictures travel with the study set (Worker 3)', () => {
  it('embeds a quiz picture in .cueory.json and restores it on import', () => {
    const pic = buildPngDataUrl(2, 2, 1);
    const quiz: Quiz = { title: 'Fruit quiz', questions: [makeQuestionWithPic(1, pic)] };
    const files = exportFiles('quiz', quiz, INFO);
    const jsonFile = files.find((f) => f.id === 'json')!;

    expect(jsonFile.blocked).toEqual([]);
    expect(jsonFile.left).toEqual([]);
    expect(jsonFile.text).toContain(pic);

    const read = readSource({ name: jsonFile.filename, text: jsonFile.text }, 'quiz', INFO);
    expect(read.ok).toBe(true);
    if (!read.ok) return;
    expect(validate(read.set).filter((p) => p.level === 'error')).toEqual([]);
    expect(read.set.assets).toHaveLength(1);
    expect(read.set.assets[0]?.path).toBe(pic);

    const restored = toolFor('quiz').fromSet(read.set);
    expect(restored.questions[0]?.image).toBe(pic);
    expect(restored.questions[0]?.imageWidth).toBe(2);
    expect(restored.questions[0]?.imageHeight).toBe(2);
    expect(restored.questions[0]?.asset?.path).toBe(pic);
  });

  it('caps embedded pictures at EMBEDDED.perSet (25) and names every picture left out', () => {
    const questions = Array.from({ length: EMBEDDED.perSet + 2 }, (_, i) => makeQuestionWithPic(i + 1));
    const quiz: Quiz = { title: 'Many pictures', questions };
    const files = exportFiles('quiz', quiz, INFO);
    const jsonFile = files.find((f) => f.id === 'json')!;

    expect(jsonFile.blocked).toEqual([]);
    const read = readSource({ name: jsonFile.filename, text: jsonFile.text }, 'quiz', INFO);
    expect(read.ok).toBe(true);
    if (!read.ok) return;
    expect(validate(read.set).filter((p) => p.level === 'error')).toEqual([]);
    expect(read.set.assets).toHaveLength(EMBEDDED.perSet);

    const joined = jsonFile.left.join(' ');
    expect(joined).toContain('Fruit question 26');
    expect(joined).toContain('Fruit question 27');
    // CSV holds no pictures at all, so it counts the two over the limit as well.
    expect(files.find((f) => f.id === 'csv')!.left.join(' ')).toContain('Not exported: 2 pictures.');
  });

  it('trims embedded pictures when the JSON file would exceed MAX_FILE_BYTES (8 MB) and names those left out', () => {
    // Build 6 valid uncompressed 640x640 RGB PNGs (~1.64 MB base64 each = ~9.8 MB > 8 MB MAX_FILE_BYTES).
    const questions = Array.from({ length: 6 }, (_, i) => makeQuestionWithPic(i + 1, buildPngDataUrl(640, 640, i + 10, 0), 640, 640));
    const quiz: Quiz = { title: 'Heavy quiz', questions };
    const files = exportFiles('quiz', quiz, INFO);
    const jsonFile = files.find((f) => f.id === 'json')!;

    expect(jsonFile.blocked).toEqual([]);
    expect(new TextEncoder().encode(jsonFile.text).length).toBeLessThanOrEqual(MAX_FILE_BYTES);
    const joined = jsonFile.left.join(' ');
    expect(joined).toContain('Fruit question 6');

    const read = readSource({ name: jsonFile.filename, text: jsonFile.text }, 'quiz', INFO);
    expect(read.ok).toBe(true);
    if (!read.ok) return;
    expect(validate(read.set).filter((p) => p.level === 'error')).toEqual([]);
    expect(read.set.assets.length).toBeLessThan(6);
  });

  it('wires Builder.tsx to src/study-set/embed-picture.ts and clears asset on remove', () => {
    const src = readFileSync(new URL('../../src/islands/practicequiz/Builder.tsx', import.meta.url), 'utf8');
    expect(src).toContain('embed-picture');
    expect(src).toContain('embedPicture');
    expect(src).toContain('asset: undefined');
  });
});
