import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { boardPuzzles, isPathPuzzle, parseWordPath, type WordPathPuzzle } from '../../src/islands/suturepath';

/** The daily /play/word-path pool: every board must fit 44 px letters on a 390 px phone (with a 16 px gutter each side). */
const folder = new URL('../../content/games/suture/', import.meta.url);
const samples: WordPathPuzzle[] = readdirSync(folder)
  .filter((name) => name.endsWith('.json'))
  .sort()
  .map((name) => parseWordPath({ id: name.replace('.json', ''), sample: true, ...JSON.parse(readFileSync(new URL(name, folder), 'utf8')) }));

describe('word path daily pool', () => {
  it('holds board-format puzzles only', () => {
    const pool = boardPuzzles(samples);
    expect(pool.length).toBeGreaterThanOrEqual(5);
    expect(pool.every(isPathPuzzle)).toBe(true);
    expect(pool.some((puzzle) => puzzle.id === 'sample-06')).toBe(false);
  });

  it('never draws a board whose letters are under 44 px on a 390 px phone', () => {
    for (const puzzle of boardPuzzles(samples)) {
      const columns = puzzle.grid[0]!.length;
      expect(390 - 2 * 16 >= columns * 44, `${puzzle.id} has ${columns} columns`).toBe(true);
    }
  });

  it('the daily route filters to the pool and the older search lives at the preview page', () => {
    const route = readFileSync(new URL('../../src/pages/play/word-path.astro', import.meta.url), 'utf8');
    expect(route).toMatch(/boardPuzzles\(await wordPathSamples\(\)\)/);
    const preview = readFileSync(new URL('../../src/pages/preview/word-search.astro', import.meta.url), 'utf8');
    expect(preview).toMatch(/noindex/);
  });
});
