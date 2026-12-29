/**
 * Shared by the round-trip tests: seeded text that is awkward for every format, and the trip itself
 * (set, then file text, then set). The same seed always gives the same document.
 */
import { expect } from 'vitest';
import { parse, serialize } from '../../src/study-set/json';
import { LIMITS, type StudySet } from '../../src/study-set/types';
import { validate } from '../../src/study-set/validate';
import { seeded } from './study-set-random';

export type Range = { readonly min: number; readonly max: number };
export const now = '2026-12-18T17:00:00Z';
const DOCUMENTS = 1000;
/** Milliseconds one test may take: each needs a few seconds at most, and a busy machine is slower. */
export const TIME = 30_000;

/** Everyday filler. No square brackets here: the fill-in tests add those where they mean something. */
export const PLAIN = [
  'apple', 'pear', 'whisk', 'x', 'naïve', 'caf\u00e9', 'cafe\u0301', 'A\u030angstro\u0308m', '\u0301', '\u{1F350}',
  '\u{1F469}\u200D\u{1F469}\u200D\u{1F467}\u200D\u{1F466}', '\u{1F44D}\u{1F3FD}', '\u{1F3F3}\uFE0F\u200D\u{1F308}', 'שלום', 'مرحبا', '\u200Fעברית\u200E', '한국', '\u1112\u1161\u11ab',
  // This letter gets longer in NFC, so json.ts leaves a text alone when it would grow.
  '\u0958',
  '<b>x</b>', '<script>alert("x")</script>', '&amp;', '"quoted"', "it's", '\\', '\\n', '=1+1', 'a,b', 'a`b', '*', '#', '__proto__', '\u00a0', '\u2028', 'pneumonoultramicroscopic'.repeat(3),
];
/** The words for text that may hold brackets, bars and line ends. */
export const WORDS = [...PLAIN, 'a|b', '|', '[', ']', '[[', ']]', '[[x|y]]', 'two\r\nlines', 'old\rline', 'new\nline', 'tab\there'];

export function maker(seed: number) {
  const random = seeded(seed);
  const int = (min: number, max: number): number => min + Math.floor(random() * (max - min + 1));
  const chance = (p: number): boolean => random() < p;
  const pick = <T>(list: readonly T[]): T => list[int(0, list.length - 1)]!;
  const many = <T>(min: number, max: number, make: (index: number) => T): T[] => Array.from({ length: int(min, max) }, (_, index) => make(index));
  const shuffle = <T>(list: readonly T[]): T[] => list.map((entry) => [random(), entry] as const).sort((a, b) => a[0] - b[0]).map(([, entry]) => entry);
  /** Words with something written, often exactly as short or as long as `range` allows, or one very long word. */
  function text({ min, max }: Range = { min: 1, max: 60 }, words: readonly string[] = WORDS): string {
    const kind = int(1, 20);
    if (kind === 1) return 'x'.repeat(min);
    if (kind === 2) return 'w'.repeat(max);
    const [length, count] = kind === 3 ? [max, Infinity] : [Math.min(max, 200), int(1, 6)];
    let out = '';
    for (let n = 0; n < count; n += 1) {
      const next = out === '' ? pick(words) : `${out} ${pick(words)}`;
      if (next.length > length) break;
      out = next;
    }
    if (kind === 3) out = out.padEnd(max, 'x');
    return out.trim() === '' ? 'x' : out;
  }
  /** Different for each `index`, from 1 to `max` characters, and inside the strictest id pattern (`a-z`, `0-9`, `-`). */
  const id = (index: number, max = 64): string => {
    const kind = int(1, 8);
    if (kind === 1 && index < 10) return String(index);
    return kind === 2 ? `i${index}-`.padEnd(max, 'z') : `item-${index}`;
  };
  const setId = (): string => (chance(0.1) ? 'a'.repeat(LIMITS.set.id.min) : chance(0.1) ? 'a-9'.padEnd(LIMITS.set.id.max, 'z') : `set-seed-${seed}`);
  return { int, chance, pick, many, shuffle, text, id, setId };
}
export type Maker = ReturnType<typeof maker>;

/** Makes and checks one document for each seed. Every failure names its seed. */
export function eachSeed(check: (make: Maker, seed: number) => void): void {
  for (let seed = 1; seed <= DOCUMENTS; seed += 1) {
    try {
      check(maker(seed), seed);
    } catch (error) {
      if (error instanceof Error) error.message = `seed ${seed}: ${error.message}`;
      throw error;
    }
  }
}

/** What the file does to text people read (json.ts): LF line ends and NFC letters, unless that makes the text longer. */
export function clean(text: string): string {
  const cleaned = text.replace(/\r\n|\r/g, '\n').normalize('NFC');
  return cleaned.length > text.length ? text : cleaned;
}

/** A copy with every text cleaned, except whatever sits under a key in `asIs`. */
export function cleanAll<T>(value: T, asIs: readonly string[] = []): T {
  if (typeof value === 'string') return clean(value) as T;
  if (Array.isArray(value)) return value.map((entry) => cleanAll(entry, asIs)) as T;
  if (typeof value !== 'object' || value === null) return value;
  return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, asIs.includes(key) ? entry : cleanAll(entry, asIs)])) as T;
}

/**
 * The set after it was written to a file and read again. `problems` are the ones the validator must name, as
 * "code path". A set with any is refused on opening, so then only the text itself is read back.
 */
export function throughFile(set: StudySet, problems: readonly string[] = []): StudySet {
  const named = (list: ReturnType<typeof validate>): string[] => list.map(({ code, path }) => `${code} ${path}`);
  expect(named(validate(set))).toEqual(problems);
  const file = serialize(set);
  const result = parse(file);
  expect({ ok: result.ok, problems: result.problems.map(({ code, path }) => `${code} ${path}`) }).toEqual({ ok: problems.length === 0, problems });
  return result.ok ? result.set : (JSON.parse(file) as StudySet);
}

/** Proves the seeds reached both ends of a limit. */
export function expectReached(texts: ReadonlyArray<{ length: number }>, { min, max }: Range): void {
  const lengths = texts.map(({ length }) => length);
  expect([lengths.reduce((a, b) => Math.min(a, b)), lengths.reduce((a, b) => Math.max(a, b))]).toEqual([min, max]);
}
