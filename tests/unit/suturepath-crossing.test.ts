import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { Cell } from '../../src/islands/suture';
import { extend, isPathPuzzle, linksCross, parseWordPath, pathsCross, startPath, type SuturePathPuzzle, traceable } from '../../src/islands/suturepath';

/**
 * No crossing lines (Christian, 2026-12-01): two diagonal steps through the same 2 by 2 block of letters would draw an X.
 * No board may be built that way, and a player's trace may not make one.
 */
describe('linksCross', () => {
  it('two diagonals of one block cross, in either order', () => {
    expect(linksCross([[0, 0], [1, 1]], [[0, 1], [1, 0]])).toBe(true);
    expect(linksCross([[1, 0], [0, 1]], [[1, 1], [0, 0]])).toBe(true);
  });
  it('the same diagonal walked twice, or a diagonal in another block, does not cross', () => {
    expect(linksCross([[0, 0], [1, 1]], [[1, 1], [0, 0]])).toBe(false);
    expect(linksCross([[0, 0], [1, 1]], [[0, 2], [1, 1]])).toBe(false);
    expect(linksCross([[0, 0], [1, 1]], [[1, 1], [2, 0]])).toBe(false);
  });
  it('a straight step never crosses anything', () => {
    expect(linksCross([[0, 0], [0, 1]], [[1, 0], [0, 1]])).toBe(false);
    expect(linksCross([[0, 0], [1, 0]], [[0, 0], [1, 1]])).toBe(false);
  });
});

describe('pathsCross', () => {
  it('finds a crossing between two paths and inside one path', () => {
    expect(pathsCross([[[0, 0], [1, 1]], [[1, 0], [0, 1]]])).toBe(true);
    expect(pathsCross([[[0, 0], [1, 1], [1, 0], [0, 1]]])).toBe(true);
  });
  it('lets diagonals share a corner or sit side by side', () => {
    expect(pathsCross([[[0, 0], [1, 1], [2, 0]], [[0, 2], [1, 2]]])).toBe(false);
    expect(pathsCross([[[0, 0], [1, 1]], [[0, 1], [1, 2]]])).toBe(false);
  });
});

const word = (answer: string, path: Cell[], special = false) => ({ answer, path, special });
/** A hand-made board: used only to ask the tracing rule, not a real puzzle. */
const puzzle = (): SuturePathPuzzle => ({
  format: 'path', id: 'x', sample: true, clue: 'x', extras: [],
  grid: ['ABCDEF', 'GHIJKL', 'MNOPQR', 'STUVWX', 'YZABCD', 'EFGHIJ', 'KLMNOP', 'QRSTUV'],
  words: [word('FOUND', [[0, 0], [1, 1], [2, 0], [3, 0], [4, 0]]), word('OTHER', [[0, 1], [0, 2], [0, 3], [0, 4], [0, 5]], true)],
});

describe('tracing', () => {
  it('refuses a diagonal step that would cross a found word, like any other ignored move', () => {
    const p = puzzle();
    // The found word's first step is (0,0) to (1,1). Stepping (0,1) to (1,0) would cross it.
    const state = { ...startPath(), found: [0], picked: [[0, 1]] as Cell[] };
    const result = extend(state, p, [1, 0]);
    expect(result.outcome).toBe('ignored');
    expect(result.state).toBe(state);
  });
  it('refuses a step that crosses a diagonal earlier in the same trace', () => {
    const p = puzzle();
    const state = { ...startPath(), picked: [[3, 3], [4, 4], [4, 3]] as Cell[] };
    expect(extend(state, p, [3, 4]).outcome).toBe('ignored');
  });
  it('still allows a diagonal step that crosses nothing', () => {
    const p = puzzle();
    const state = { ...startPath(), picked: [[3, 3]] as Cell[] };
    expect(extend(state, p, [4, 4]).outcome).toBe('added');
  });
});

describe('every stored puzzle', () => {
  const dirs = ['content/games/suture', 'tests/fixtures/puzzles/good/games/suture'];
  for (const dir of dirs) {
    for (const file of readdirSync(new URL(`../../${dir}`, import.meta.url)).filter((name) => name.endsWith('.json'))) {
      it(`${dir}/${file} has no crossing diagonal links`, () => {
        const data = JSON.parse(readFileSync(new URL(`../../${dir}/${file}`, import.meta.url), 'utf8')) as Record<string, unknown>;
        if (data.format !== 'path') return;
        const parsed = parseWordPath({ ...data, id: file, sample: true });
        expect(isPathPuzzle(parsed)).toBe(true);
        if (isPathPuzzle(parsed)) expect(pathsCross(parsed.words.map((answer) => answer.path))).toBe(false);
      });
    }
  }
});

describe('extra words follow the same no-crossing rule as a trace', () => {
  it('refuses a word whose only route crosses itself, and keeps one with a clean route', () => {
    expect(traceable(['AB', 'CD'], 'ADCB')).toBe(false);
    expect(traceable(['AB', 'CD'], 'ABDC')).toBe(true);
    // The first route tried crosses itself; another one spells the same word without crossing.
    expect(traceable(['AAA', 'AAB'], 'ABAA')).toBe(true);
  });
});
