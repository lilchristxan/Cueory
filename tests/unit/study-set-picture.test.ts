import { describe, expect, it } from 'vitest';
import labelIt from '../../content/label-it/study-skills-01.json';
import { capPictureSize } from '../../src/islands/labelit/model';
import { boardToSet, labelFileToSet, type LabelItFile } from '../../src/study-set/adapters/labelit';
import { EMBEDDED, embeddedProblem, readPicture } from '../../src/study-set/picture';
import { canonicalize, parse, serialize } from '../../src/study-set/json';
import type { Asset, StudySet } from '../../src/study-set/types';
import { validate } from '../../src/study-set/validate';
import {
  CURVES, DISPLAY_P3, SRGB, address, bytesOf, chunk, colorProfile, frame, gif, gifApp, gifNote, jpeg, jpegProfile, notes, part, photoNotes, png, pngAddress, profile, realJpeg, riffPart, webp, webpExtended, webpLossless,
} from './study-set-pictures';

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
  const kinds: Array<[string, (w: number, h: number) => number[]]> = [['png', png], ['gif', gif], ['jpeg', jpeg], ['webp', webp], ['webp', webpExtended], ['webp', webpLossless]];
  it('reads the size of each kind', () => {
    for (const [type, make] of kinds) {
      for (const [w, h] of [[1, 1], [300, 200], [1280, 959]] as const) {
        expect(embeddedProblem(address(type, make(w, h)), w, h), `${type} ${w} x ${h}`).toBeUndefined();
        expect(embeddedProblem(address(type, make(w, h)), w + 1, h), type).toBe('wrong-size');
      }
      expect(embeddedProblem(address(type, make(1281, 5)), 1281, 5), type).toBe('too-large');
    }
    for (const bytes of [jpeg(300, 200, [], [], 0xc2), jpeg(300, 200, [...part(0xe1, Array<number>(700).fill(0)), 0xff, ...part(0xc4, [1, 2])])]) {
      expect(embeddedProblem(address('jpeg', bytes), 300, 200)).toBeUndefined();
    }
  });
  it('refuses a picture cut short at any byte', () => {
    for (const [type, make] of kinds) {
      const bytes = make(300, 200);
      // A GIF without its last byte, the end marker, is still whole.
      for (let end = 0; end < bytes.length - (type === 'gif' ? 1 : 0); end += 1) expect(embeddedProblem(address(type, bytes.slice(0, end)), 300, 200), `${type} ${end}`).toBe('not-a-picture');
    }
  });
  it('refuses anything else, and a size of zero', () => {
    for (const words of ['', '<svg xmlns="http://www.w3.org/2000/svg"></svg>', '<!doctype html><script></script>', 'BM', '%PDF-1.7', 'RIFF0000WAVEfmt ']) {
      expect(embeddedProblem(`data:image/png;base64,${btoa(words)}`, 5, 5), words).toBe('not-a-picture');
    }
    for (const bytes of [png(0, 5), png(5, 0), gif(0, 5), jpeg(5, 0), webp(0, 5)]) expect(embeddedProblem(address('png', bytes), 5, 5)).toBe('not-a-picture');
  });
  it('ends on a JPEG with bad part lengths or no frame', () => {
    for (const bytes of [[0xff, 0xd8, 0xff, 0xe1, 0, 0, ...jpeg(5, 5)], [0xff, 0xd8, 0xff, 0xda, 0, 4, 0, 0, 0xff, 0xd9], [0xff, 0xd8, ...Array<number>(100_000).fill(0xff)]]) {
      expect(embeddedProblem(address('jpeg', bytes), 5, 5)).toBe('not-a-picture');
    }
  });
  it('counts every frame of a GIF, not only its screen', () => {
    for (const parts of [frame(14_000, 14_000), [...frame(10, 10), ...frame(5, 1281)], frame(10, 10, 1275, 0)]) {
      expect(embeddedProblem(address('gif', gif(10, 10, parts)), 10, 10)).toBe('too-large');
    }
    expect(embeddedProblem(address('gif', gif(10, 10, [...gifNote, ...frame(4, 4, 6, 6)])), 10, 10)).toBeUndefined();
  });
  it('takes the size of a photo with a quarter turn as it is shown', () => {
    expect(embeddedProblem(address('jpeg', jpeg(300, 200, photoNotes(6))), 200, 300)).toBeUndefined();
    expect(embeddedProblem(address('jpeg', jpeg(300, 200, photoNotes(3))), 200, 300)).toBe('wrong-size');
  });
});

describe('what goes into a set with a picture', () => {
  /** The picture's bytes after Label it's own board is saved with it. */
  const saved = (type: string, bytes: number[], width = 30, height = 20) => {
    const picture = { src: address(type, bytes), alt: 'Your picture', width, height, credit: '' };
    const { set, leftOut } = boardToSet({ id: 'board', picture, shapes: [], mode: 'all', header: '', extra: '', answers: {} }, { id: 'set-own-picture', now: '2026-12-18T17:00:00Z' });
    return { set, leftOut, bytes: bytesOf(set.assets[0]!.path), problems: validate(set).map(({ code, path }) => `${code} ${path}`) };
  };
  const secret = text('SECRET');
  it('is the picture alone, without notes, comments or bytes after the end', () => {
    const cases: Array<[string, number[], number[]]> = [
      ['png', png(30, 20, [...chunk('tEXt', secret), ...chunk('eXIf', notes()), ...chunk('iTXt', secret), ...chunk('tIME', secret), ...chunk('iCCP', [...text('sRGB'), 0, 0, ...secret]), ...chunk('prVt', secret), ...chunk('gAMA', [0, 0, 1, 1])], secret), png(30, 20, chunk('gAMA', [0, 0, 1, 1]))],
      ['gif', gif(30, 20, [...gifNote, ...gifApp('XMP DataXMP', secret), ...gifApp('NETSCAPE2.0', [1, 0, 0]), 0x21, 0xf9, 4, 0, 1, 0, 0, 0, ...frame(30, 20), ...gifNote], secret), gif(30, 20, [...gifApp('NETSCAPE2.0', [1, 0, 0]), 0x21, 0xf9, 4, 0, 1, 0, 0, 0, ...frame(30, 20)])],
      ['jpeg', jpeg(30, 20, [...photoNotes(), ...part(0xfe, secret), ...part(0xe2, secret), ...part(0xed, secret), ...part(0xee, text('Adobe').concat([0, 100, 0, 0, 0, 0, 1], secret))], secret), jpeg(30, 20, part(0xee, text('Adobe').concat([0, 100, 0, 0, 0, 0, 1])))],
      ['jpeg', jpeg(30, 20, part(0xe0, [...text('JFIF'), 0, 1, 2, 0, 0, 1, 0, 1, 2, 1, ...secret])), jpeg(30, 20, part(0xe0, [...text('JFIF'), 0, 1, 2, 0, 0, 1, 0, 1, 0, 0]))],
      ['webp', [...webpExtended(30, 20, 0x3c, riffPart('EXIF', notes()), riffPart('XMP ', secret), riffPart('what', secret)), ...secret], webpExtended(30, 20, 0x10)],
    ];
    for (const [type, before, after] of cases) {
      const result = saved(type, before);
      expect(result.bytes, type).toEqual(after);
      expect(result.problems, type).toEqual([]);
      expect(result.leftOut, type).toEqual([]);
      expect(saved(type, after).bytes, type).toEqual(after);
    }
  });
  it('keeps only the turn of a photo, so it still stands upright', () => {
    for (const [type, bytes] of [['jpeg', jpeg(20, 30, photoNotes(6))], ['png', png(20, 30, chunk('eXIf', notes(6)))], ['webp', webpExtended(20, 30, 8, riffPart('EXIF', notes(6)))]] as const) {
      const result = saved(type, bytes);
      expect(result.problems, type).toEqual([]);
      expect(String.fromCharCode(...result.bytes), type).not.toContain('SECRET');
      expect(String.fromCharCode(...result.bytes), type).toContain(String.fromCharCode(1, 0x12, 0, 3, 0, 0, 0, 1, 0, 6));
      expect(saved(type, result.bytes).bytes, type).toEqual(result.bytes);
    }
  });
  it('puts back an end marker that is missing, only when every pixel is there', () => {
    expect(saved('gif', gif(30, 20).slice(0, -1))).toMatchObject({ bytes: gif(30, 20), problems: [], leftOut: [] });
    // Each block is two bits here, so five blocks need ten.
    const whole = realJpeg(5, [0, 0x3f]);
    for (const cut of [1, 2]) expect(saved('jpeg', whole.slice(0, -cut), 40, 8)).toMatchObject({ bytes: whole, problems: [], leftOut: [] });
    const notWhole = [realJpeg(5, [0]), realJpeg(5, [0, 0xff]), realJpeg(9, [0, 0x3f])];
    for (const bytes of notWhole) expect(saved('jpeg', bytes.slice(0, -2), 40, 8).leftOut).toHaveLength(1);
    // With restart marks: one after every four blocks.
    const marked = realJpeg(5, [0, 0xff, 0xd0, 0x3f], part(0xdd, [0, 4]));
    expect(saved('jpeg', marked.slice(0, -2), 40, 8)).toMatchObject({ bytes: marked, problems: [] });
    expect(saved('jpeg', realJpeg(5, [0], part(0xdd, [0, 4])).slice(0, -2), 40, 8).leftOut).toHaveLength(1);
  });
  it('names a color profile that is dropped, unless it is plain sRGB', () => {
    const named = [{ item: 'board', part: 'picture', reason: 'Its color profile was removed, so its colors may look a little different.' }];
    const pngWith = (name: string) => png(30, 20, chunk('iCCP', [...text(name), 0, 0, 1, 2]));
    for (const version of [2, 4]) {
      for (const [name, lost] of [['Display P3', true], ['sRGB IEC61966-2.1', false], ['sRGB', false], ['Linear sRGB', true], ['SECRET screen', true]] as const) {
        const data = profile(name, version);
        const cases = [['jpeg', jpeg(30, 20, jpegProfile(data)), jpeg(30, 20)], ['webp', webpExtended(30, 20, 0x20, riffPart('ICCP', data)), webpExtended(30, 20)], ['png', pngWith(name), png(30, 20)]] as const;
        for (const [type, before, after] of cases) expect(saved(type, before), `${type} ${name}`).toMatchObject({ bytes: after, problems: [], leftOut: lost ? named : [] });
      }
    }
    for (const damaged of [[], profile('sRGB').slice(0, 150), Array<number>(200).fill(255)]) expect(saved('jpeg', jpeg(30, 20, jpegProfile(damaged))).leftOut).toEqual(named);
  });
  it('knows plain sRGB by its colors, whatever the profile is called', () => {
    const cases: Array<[string, number[], boolean]> = [
      ['formula', colorProfile('ICC Profile', SRGB), false], ['Chromium', colorProfile('ICC Profile', SRGB, CURVES.chromium), false], ['table', colorProfile('SECRET screen', SRGB, CURVES.table), false],
      ['wide colors under the wrong name', colorProfile('sRGB', DISPLAY_P3), true], ['another power', colorProfile('sRGB', SRGB, CURVES.power), true],
      ['straight', colorProfile('sRGB', SRGB, CURVES.straight), true],
    ];
    for (const [name, data, lost] of cases) {
      expect(saved('jpeg', jpeg(30, 20, jpegProfile(data))).leftOut, name).toHaveLength(lost ? 1 : 0);
      expect(saved('webp', webpExtended(30, 20, 0x20, riffPart('ICCP', data))).leftOut, name).toHaveLength(lost ? 1 : 0);
    }
  });
  it('takes a picture at the length limit that cleaning makes a little longer', () => {
    // The length of the data address is exactly the limit, and the missing end marker makes it longer.
    const start = realJpeg(5, [0, 0x3f]).slice(0, -2);
    const room = Math.floor((EMBEDDED.chars - 'data:image/jpeg;base64,'.length) / 4) * 3 - start.length;
    const bytes = realJpeg(5, [0, 0x3f, ...Array<number>(room).fill(0)]).slice(0, -2);
    const path = `data:image/jpeg;base64,${Buffer.from(bytes).toString('base64')}`;
    expect(path.length).toBeGreaterThan(EMBEDDED.chars - 4);
    const asset = { id: 'own', kind: 'image' as const, path, alt: '', width: 40, height: 8, credit: '' };
    const set = canonicalize({ ...saved('png', png(30, 20)).set, assets: [{ ...asset, id: 'picture' }] });
    expect(set.assets[0]!.path.length).toBeGreaterThan(EMBEDDED.chars);
    expect(validate(set)).toEqual([]);
  });
  it('reads a WebP frame with very many empty parts', () => {
    const empty = Array.from({ length: 200_000 }, () => [0x41, 0x4c, 0x50, 0x48, 0, 0, 0, 0]).flat();
    const lossy = webp(30, 20).slice(12);
    const moving = webpExtended(30, 20, 2, riffPart('ANMF', [0, 0, 0, 0, 0, 0, 29, 0, 0, 19, 0, 0, 1, 0, 0, 0, ...lossy].concat(empty)));
    const path = `data:image/webp;base64,${Buffer.from(moving).toString('base64')}`;
    expect(readPicture(Uint8Array.from(moving))).toMatchObject({ width: 30, height: 20 });
    expect(embeddedProblem(path, 30, 20)).toBe(path.length > EMBEDDED.chars ? 'too-long' : undefined);
  });
  it('leaves out a picture that cannot be cleaned, and says so', () => {
    const result = saved('jpeg', jpeg(30, 20, photoNotes()).slice(0, -2));
    expect(result.bytes).toEqual([]);
    expect(result.leftOut).toEqual([{ item: 'board', part: 'picture', reason: 'The picture is damaged or incomplete.' }]);
    expect(result.problems).toEqual(['not-same-site assets[0].path']);
  });
});

describe('pictures inside a set', () => {
  const asset = (n: number, path: string, width = 100, height = 80): Asset => ({ id: `own-${n}`, kind: 'image', path, alt: '', width, height, credit: '' });
  const setWith = (...paths: string[]): StudySet => {
    const set = structuredClone(labelFileToSet(labelIt as LabelItFile, '2026-12-18T17:00:00Z'));
    return { ...set, sample: false, assets: [...set.assets, ...paths.map((path, i) => asset(i, path))] };
  };
  const problems = (set: StudySet) => validate(set).map(({ code, path }) => `${code} ${path}`);

  it('takes each of the four kinds, up to the limits', () => {
    const paths = [address('png', png(100, 80)), address('jpeg', jpeg(100, 80)), address('webp', webp(100, 80)), address('gif', gif(100, 80))];
    expect(problems(setWith(...paths))).toEqual([]);
    const longest = (chars: number) => {
      const data = 'A'.repeat(chars - pngAddress(100, 80).length);
      return pngAddress(100, 80).replace(/=*$/, '') + data;
    };
    expect(embeddedProblem(longest(EMBEDDED.chars), 100, 80)).not.toBe('too-long');
    expect(embeddedProblem(longest(EMBEDDED.chars + 40), 100, 80)).toBe('too-long');
    expect(problems(setWith(longest(EMBEDDED.chars + 40)))).toEqual(['too-long assets[1].path']);
  });
  it('refuses a picture over 1280 pixels, and a record that does not match', () => {
    expect(problems(setWith(pngAddress(1281, 5)))).toEqual(['out-of-range assets[1].path']);
    const set = setWith(pngAddress(100, 80));
    set.assets[1]!.height = 1281;
    expect(problems(set)).toEqual(['bad-value assets[1]']);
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
  it('loses its notes when a set made elsewhere is read, and when a set is saved', () => {
    const noted = address('jpeg', jpeg(100, 80, [...photoNotes(), ...jpegProfile(profile('Display P3'))]));
    const clean = address('jpeg', jpeg(100, 80));
    const set = setWith(noted, pngAddress(100, 80));
    const read = parse(JSON.stringify(set));
    if (!read.ok) throw new Error(JSON.stringify(read.problems));
    expect(read.set.assets.map(({ path }) => path)).toEqual([set.assets[0]!.path, clean, pngAddress(100, 80)]);
    expect(read.problems.map(({ code, path, level }) => `${level} ${code} ${path}`)).toEqual(['warning color-profile-removed assets[1].path']);
    expect(serialize(set)).toContain(clean);
    expect(serialize(set)).not.toContain(noted);
    expect(set.assets[1]!.path).toBe(noted);
    expect(parse(serialize(set))).toEqual({ ok: true, set: canonicalize(set), problems: [] });
  });
  it('still refuses a set whose picture cannot be read', () => {
    const read = parse(JSON.stringify(setWith(address('jpeg', jpeg(100, 80, photoNotes()).slice(0, -2)))));
    expect(read.ok).toBe(false);
    expect(read.problems.map(({ code, path }) => `${code} ${path}`)).toEqual(['not-same-site assets[1].path']);
  });
});
