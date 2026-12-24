import { describe, expect, it } from 'vitest';
import labelIt from '../../content/label-it/study-skills-01.json';
import { capPictureSize } from '../../src/islands/labelit/model';
import { labelFileToSet, type LabelItFile } from '../../src/study-set/adapters/labelit';
import { EMBEDDED, embeddedProblem, readPictureHeader } from '../../src/study-set/picture';
import type { Asset, StudySet } from '../../src/study-set/types';
import { validate } from '../../src/study-set/validate';
import { address, gif, jpeg, part, png, pngAddress, webp, webpExtended, webpLossless } from './study-set-pictures';

const read = (bytes: number[]) => readPictureHeader((at) => bytes[at] ?? Number.NaN);
const text = (words: string) => [...words].map((letter) => letter.charCodeAt(0));

describe('picture sizes', () => {
  it('scales the longer side to 1280, never up, and never to nothing', () => {
    const cases: Array<[number, number, number, number]> = [
      [1280, 1280, 1280, 1280], [1281, 1281, 1280, 1280], [1281, 640, 1280, 640], [4000, 3000, 1280, 960], [3000, 4000, 960, 1280],
      [8160, 6144, 1280, 964], [1, 1, 1, 1], [60_000, 2, 1280, 1], [2, 60_000, 1, 1280], [Number.NaN, 5, 0, 0],
    ];
    for (const [w, h, width, height] of cases) expect(capPictureSize(w, h), `${w} x ${h}`).toEqual({ width, height });
  });
  it('keeps the shape of the picture to within half a pixel, so masks stay on their places', () => {
    for (let w = 1; w < 9000; w += 271) {
      for (let h = 1; h < 9000; h += 313) {
        const { width, height } = capPictureSize(w, h);
        const scale = Math.min(1, EMBEDDED.side / Math.max(w, h));
        expect(Math.max(width, height)).toBeLessThanOrEqual(EMBEDDED.side);
        expect(Math.abs(width - Math.max(1, w * scale))).toBeLessThanOrEqual(0.5);
        expect(Math.abs(height - Math.max(1, h * scale))).toBeLessThanOrEqual(0.5);
      }
    }
  });
});

describe('reading what a picture is from its bytes', () => {
  it('reads the type and size of each kind', () => {
    for (const [w, h] of [[1, 1], [300, 200], [1280, 959], [16_383, 5000]] as const) {
      expect(read(png(w, h))).toEqual({ type: 'image/png', width: w, height: h });
      expect(read(gif(w, h))).toEqual({ type: 'image/gif', width: w, height: h });
      for (const bytes of [jpeg(w, h), jpeg(w, h, [], 0xc2), jpeg(w, h, [...part(0xe1, 700), 0xff, ...part(0xc4, 20)])]) {
        expect(read(bytes)).toEqual({ type: 'image/jpeg', width: w, height: h });
      }
      for (const bytes of [webp(w, h), webpExtended(w, h), webpLossless(w, h)]) expect(read(bytes)).toEqual({ type: 'image/webp', width: w, height: h });
    }
    expect(read(png(4_000_000_000, 3))).toEqual({ type: 'image/png', width: 4_000_000_000, height: 3 });
  });
  it('refuses anything else, a size of zero, and a picture cut short at any byte', () => {
    for (const words of ['', '<svg xmlns="http://www.w3.org/2000/svg"></svg>', '<!doctype html><script></script>', 'BM', '%PDF-1.7', 'RIFF0000WAVEfmt ']) expect(read(text(words)), words).toBeUndefined();
    for (const bytes of [png(0, 5), png(5, 0), gif(0, 5), jpeg(5, 0), webp(0, 5)]) expect(read(bytes)).toBeUndefined();
    for (const [bytes, needed] of [[png(300, 200), 24], [gif(300, 200), 10], [jpeg(300, 200), 11], [webp(300, 200), 30], [webpExtended(300, 200), 30], [webpLossless(300, 200), 25]] as const) {
      expect(read(bytes.slice(0, needed))).toBeDefined();
      for (let end = 0; end < needed; end += 1) expect(read(bytes.slice(0, end)), `${end}`).toBeUndefined();
    }
  });
  it('ends on a JPEG with bad part lengths or no frame', () => {
    expect(read([0xff, 0xd8, 0xff, 0xe1, 0, 0, ...jpeg(5, 5)])).toBeUndefined();
    expect(read([0xff, 0xd8, 0xff, 0xda, 0, 4, 0, 0])).toBeUndefined();
    expect(read([0xff, 0xd8, ...Array<number>(200_000).fill(0xff)])).toBeUndefined();
  });
});

describe('pictures inside a set', () => {
  const asset = (n: number, path: string): Asset => ({ id: `own-${n}`, kind: 'image', path, alt: '', width: 100, height: 80, credit: '' });
  const setWith = (...paths: string[]): StudySet => {
    const set = structuredClone(labelFileToSet(labelIt as LabelItFile, '2026-12-18T17:00:00Z'));
    return { ...set, sample: false, assets: [...set.assets, ...paths.map((path, i) => asset(i, path))] };
  };
  const problems = (set: StudySet) => validate(set).map(({ code, path }) => `${code} ${path}`);

  it('takes each of the four kinds, up to the limits', () => {
    const paths = [address('png', png(1280, 1280)), address('jpeg', jpeg(1280, 9)), address('webp', webp(9, 1280)), address('gif', gif(1, 1))];
    expect(problems(setWith(...paths))).toEqual([]);
    const full = pngAddress(100, 80).replace(/=*$/, '');
    const longest = full + 'A'.repeat(EMBEDDED.chars - full.length);
    expect(embeddedProblem(longest)).toBeUndefined();
    expect(embeddedProblem(`${longest}A`)).toBe('too-long');
    expect(problems(setWith(`${longest}A`))).toEqual(['too-long assets[1].path']);
  });
  it('refuses a picture over 1280 pixels, by its bytes or by its record', () => {
    expect(problems(setWith(pngAddress(1281, 5)))).toEqual(['out-of-range assets[1].path']);
    const set = setWith(pngAddress(100, 80));
    set.assets[1]!.height = 1281;
    expect(problems(set)).toEqual(['out-of-range assets[1].height']);
  });
  it('refuses whatever could carry a script, and whatever is not a picture', () => {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>';
    for (const path of [
      `data:image/svg+xml;base64,${btoa(svg)}`, `data:image/svg+xml,${encodeURIComponent(svg)}`, `data:image/png;base64,${btoa(svg)}`,
      `data:text/html;base64,${btoa('<p>x</p>')}`, 'data:image/png;base64,', 'data:image/png;base64,%%%', 'data:image/png,abc',
      pngAddress(5, 5).replace('data:', 'DATA:'), pngAddress(5, 5).replace(',', ',\n'), pngAddress(0, 5), ` ${pngAddress(5, 5)}`,
    ]) expect(problems(setWith(path)), path).toEqual(['not-same-site assets[1].path']);
  });
  it('holds 25, not 26, and none in a public sample', () => {
    const many = (n: number) => Array<string>(n).fill(pngAddress(100, 80));
    expect(problems(setWith(...many(25)))).toEqual([]);
    expect(problems(setWith(...many(26)))).toEqual(['too-many assets']);
    expect(problems({ ...setWith(...many(1)), sample: true })).toEqual(['not-same-site assets[1].path']);
  });
});
