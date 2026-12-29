import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { recordResult, type GameStats } from '../../src/islands/gamestats';
import { nextStarter, promptOfTheDay, type HelloStarter } from '../../src/islands/hello-cards';
import { loadPicclineSave, savePicclineBoard } from '../../src/islands/picclinesave';
import { dayNumber, playablePuzzles, puzzleForDay } from '../../src/islands/pulse';
import { boardPuzzles, parsePathPuzzle, startPath, type SuturePathPuzzle } from '../../src/islands/suturepath';
import { keeperFor } from '../../src/scripts/printsheet';

/**
 * Today's real puzzle and theme (D-61). The database is a stand-in for fetch, the address and key are made up, and every
 * "real" puzzle here is one of the public samples under another day's date.
 */
const PROJECT = 'https://abcdefghijklmnopqrst.supabase.co';
const KEY = 'sb_publishable_example_not_a_real_key';
const TODAY = new Date(2026, 11, 29, 12);
const DATE = '2026-12-29';
const words = [{ word: 'grace', cue: 'a sample' }, { word: 'candy', cue: 'a sample' }];
const sample = (path: string) => JSON.parse(readFileSync(new URL(`../../content/games/${path}.json`, import.meta.url), 'utf8'));
const board = (id: string, file: string) => ({ ...sample(`suture/${file}`), id, sample: false });

const row = (game: string, puzzle: unknown, date = DATE) => ({ game, date, puzzle });
const word = row('pulse', { word: 'olive', cue: 'a stand-in' });
const theme = row('theme', { theme: 'sample theme', occasion: 'a sample day' });

/** The module as a build with (or without) a database has it, and the requests it makes. */
async function build(answer: () => Promise<Response> | Response, env: Record<string, string> = { PUBLIC_SUPABASE_URL: PROJECT, PUBLIC_SUPABASE_PUBLISHABLE_KEY: KEY }, themeLine = true) {
  vi.resetModules();
  // The page's own theme line is what says this build may ask (realPuzzlesShown).
  vi.stubGlobal('document', { querySelector: (selector: string) => (themeLine && selector === '[data-day-theme]' ? {} : null) });
  vi.stubEnv('PUBLIC_SUPABASE_URL', '');
  vi.stubEnv('PUBLIC_SUPABASE_PUBLISHABLE_KEY', '');
  for (const [name, value] of Object.entries(env)) vi.stubEnv(name, value);
  const fetch = vi.fn(async (_url: string, _init?: RequestInit) => answer());
  vi.stubGlobal('fetch', fetch);
  return { fetch, ...(await import('../../src/islands/dailypuzzle')) };
}
const json = (body: unknown, status = 200) => () => new Response(JSON.stringify(body), { status });

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('asking the database for today', () => {
  it('never asks in a build without a database address, and hands back the samples', async () => {
    const day = await build(json([word]), {});
    expect(day.hasDayPuzzles()).toBe(false);
    expect(await day.dayPuzzles('pulse', words, TODAY)).toEqual(words);
    expect(await day.loadToday('theme', TODAY)).toEqual({ puzzles: [] });
    expect(day.fetch).not.toHaveBeenCalled();
  });

  it('never asks on a page the build left without its theme line (the live site, until the switch is on)', async () => {
    const day = await build(json([word, theme]), undefined, false);
    expect(day.hasDayPuzzles()).toBe(false);
    expect(await day.dayPuzzles('pulse', words, TODAY)).toEqual(words);
    expect(day.fetch).not.toHaveBeenCalled();
    const { realPuzzlesShown } = await import('../../src/config/crossword');
    const { realPuzzlesOpen } = await import('../../src/config/site');
    expect(realPuzzlesOpen).toBe(false);
    expect(realPuzzlesShown({ WORKERS_CI: '1', WORKERS_CI_BRANCH: 'main' })).toBe(false);
    expect(realPuzzlesShown({ WORKERS_CI: '1', WORKERS_CI_BRANCH: 'staging' })).toBe(true);
    expect(realPuzzlesShown({ WORKERS_CI: '1', WORKERS_CI_BRANCH: 'main' }, true)).toBe(true);
    for (const page of ['src/components/GameFrame.astro', 'src/pages/play.astro']) {
      expect(readFileSync(new URL(`../../${page}`, import.meta.url), 'utf8')).toMatch(/\{realPuzzlesShown\(.*?\) && <(p|span)[^>]*data-day-theme/);
    }
  });

  it('asks for one game and one date with the public key only, once however many parts of the page need it', async () => {
    const day = await build(json([word, theme]));
    expect(day.hasDayPuzzles()).toBe(true);
    await Promise.all([day.dayPuzzles('pulse', words, TODAY), day.loadToday('pulse', TODAY)]);
    await day.dayPuzzles('pulse', words, new Date(2026, 11, 29, 23, 59));
    expect(day.fetch.mock.calls).toEqual([[`${PROJECT}/rest/v1/rpc/daily_puzzle?game=pulse&day=${DATE}`, { headers: { apikey: KEY } }]]);
  });

  it('plays the real word on its own day only', async () => {
    const day = await build(json([word, theme]));
    const list = await day.dayPuzzles('pulse', words, TODAY);
    expect(puzzleForDay(playablePuzzles(list), dayNumber(TODAY))).toMatchObject({ word: 'olive' });
    // A tab left open past midnight goes on to the new day's sample, never yesterday's real word.
    for (const offset of [-1, 1, 2, 3]) {
      const other = new Date(2026, 11, 29 + offset);
      expect(puzzleForDay(list, dayNumber(other))).toBe(puzzleForDay(words, dayNumber(other)));
    }
    // The printed keeper's page shows the word that was played.
    const saved = { on: true, stats: [{ game: 'vialo' as const, day: DATE, solved: true, tries: 3 }] };
    expect(keeperFor(list, saved, TODAY)?.word).toBe('olive');
  });

  it('gives each crossword level its own puzzle, and the sample where the day has none', async () => {
    const levels = [['easy', 'sample-07'], ['mid', 'sample-08']] as const;
    const day = await build(json(levels.map(([level, file]) => row('cueword', { ...sample(`cueword/${file}`), id: `${DATE}-${level}`, sample: false }))));
    const samples = [{ id: 'sample-easy', level: 'easy' }, { id: 'sample-mid', level: 'mid' }, { id: 'sample-hard', level: 'hard' }];
    const list = await day.dayPuzzles('cueword', samples, TODAY);
    const today = (level: string) => puzzleForDay(list.filter((puzzle) => puzzle.level === level), dayNumber(TODAY))?.id;
    expect(['easy', 'mid', 'hard'].map(today)).toEqual([`${DATE}-easy`, `${DATE}-mid`, 'sample-hard']);
  });

  it.each([
    ['a server error', json({ message: 'sample failure' }, 500)],
    ['a paused project', json({}, 540)],
    ['no connection', () => Promise.reject(new TypeError('Failed to fetch'))],
    ['an answer that is not JSON', () => new Response('<html>')],
    ['an answer that is not a list', json({ message: 'sample' })],
    ['a day with nothing loaded', json([])],
    ["another day's puzzle", json([row('pulse', word.puzzle, '2026-12-30')])],
    ["another game's puzzle", json([row('suture', board('real', 'sample-02'))])],
    ['a puzzle that fails its check', json([row('pulse', { word: 'OLIVES', cue: 'a stand-in' })])],
    ['rows that are not puzzles', json([null, 5, 'x', {}])],
  ])('plays the sample, and says nothing, on %s', async (_name, answer) => {
    const quiet = [vi.spyOn(console, 'error'), vi.spyOn(console, 'warn')];
    const day = await build(answer);
    expect(await day.dayPuzzles('pulse', words, TODAY)).toEqual(words);
    // And it doesn't try again on this page.
    await day.dayPuzzles('pulse', words, TODAY);
    expect(day.fetch).toHaveBeenCalledTimes(1);
    for (const spy of quiet) expect(spy).not.toHaveBeenCalled();
  });

  it('stops waiting for a slow database, and a late answer changes nothing', async () => {
    let answer!: (reply: Response) => void;
    const day = await build(() => new Promise<Response>((resolve) => { answer = resolve; }));
    vi.useFakeTimers();
    let list: unknown;
    void day.dayPuzzles('pulse', words, TODAY).then((value) => { list = value; });
    await vi.advanceTimersByTimeAsync(day.DAY_WAIT_MS - 1);
    expect(list).toBeUndefined();
    await vi.advanceTimersByTimeAsync(1);
    expect(list).toEqual(words);
    answer(new Response(JSON.stringify([word])));
    await vi.advanceTimersByTimeAsync(1000);
    expect(await day.dayPuzzles('pulse', words, TODAY)).toEqual(words);
  });

  it('asks for exactly what the database function takes and the table holds', async () => {
    const sql = readFileSync(new URL('../../supabase/migrations/20261229043000_daily_puzzles.sql', import.meta.url), 'utf8');
    expect(sql).toContain('create function public.daily_puzzle(game text, day date)');
    expect(sql).toContain('grant execute on function public.daily_puzzle(text, date) to anon, authenticated;');
    const day = await build(json([]));
    for (const feed of ['theme', 'pulse', 'cueword', 'suture', 'hello-cards'] as const) {
      expect(sql.split('check (game in (')[1]!.split('))')[0]).toContain(`'${feed}'`);
      await day.loadToday(feed, TODAY);
      expect(day.fetch.mock.lastCall![0]).toContain(`?game=${feed}&day=${DATE}`);
    }
  });
});

describe("the day's hello cards", () => {
  const pile = sample('hello-cards/starters').starters as HelloStarter[];
  const own = [
    { id: 'patient-2026-12-29', category: 'patients', depth: 'small', text: 'A stand-in question for today?' },
    { id: 'yourself-2026-12-29', category: 'yourself', depth: 'small', text: 'Another stand-in question for today?' },
  ];

  it('come up first, give the prompt of the day, and leave the standing pile behind them', async () => {
    const day = await build(json([row('hello-cards', { starters: own }), theme]));
    const list = await day.dayPuzzles('hello-cards', pile, TODAY);
    expect(list).toHaveLength(pile.length + own.length);
    let seen: string[] = [];
    const drawn: string[] = [];
    for (let i = 0; i < 4; i++) {
      const next = nextStarter(list, 'all', 'small', seen, drawn.at(-1) ?? null, () => 0.5);
      drawn.push(next.starter!.id);
      seen = next.seen;
    }
    expect(drawn.slice(0, 2).sort()).toEqual(own.map((card) => card.id));
    for (const id of drawn.slice(2)) expect(pile.map((card) => card.id)).toContain(id);
    expect(own.map((card) => card.id)).toContain(promptOfTheDay(list, TODAY, 'small')!.id);
    // No deep card today, and nothing of today's on another day: the usual prompt.
    expect(promptOfTheDay(list, TODAY, 'deep')).toEqual(promptOfTheDay(pile, TODAY, 'deep'));
    const tomorrow = new Date(2026, 11, 30);
    expect(promptOfTheDay(list, tomorrow, 'small')).toEqual(promptOfTheDay(pile, tomorrow, 'small'));
  });
});

describe("the day's theme", () => {
  const line = (feed: string) => ({ dataset: { dayTheme: feed }, textContent: 'as built', hidden: true });
  const page = (...lines: ReturnType<typeof line>[]) => ({ querySelectorAll: () => lines }) as unknown as ParentNode;

  it('fills the line that asks for it, with the request the game already made', async () => {
    const day = await build(() => new Response(JSON.stringify([word, row('theme', theme.puzzle, new Date().toLocaleDateString('en-CA'))])));
    const shown = line('pulse');
    await Promise.all([day.showDayTheme(page(shown)), day.dayPuzzles('pulse', words)]);
    expect(shown).toMatchObject({ textContent: 'sample theme', hidden: false });
    expect(day.fetch).toHaveBeenCalledTimes(1);
  });

  it('leaves the line hidden on a day without one, and without a database', async () => {
    // (the stand-in page here has a line either way: these two are about the answer and the settings)
    const today = row('theme', theme.puzzle, new Date().toLocaleDateString('en-CA'));
    for (const make of [() => build(json([])), () => build(json([today]), {})]) {
      const day = await make();
      const hidden = line('theme');
      await day.showDayTheme(page(hidden));
      expect(hidden).toEqual(line('theme'));
    }
  });
});

describe('a day that changes from its sample to a real puzzle', () => {
  const memory = () => {
    const data = new Map<string, string>();
    return { getItem: (key: string) => data.get(key) ?? null, setItem: (key: string, value: string) => void data.set(key, value), removeItem: (key: string) => void data.delete(key) };
  };

  it('never puts one board\'s progress on the other, and keeps both', async () => {
    const day = await build(json([row('suture', board(`${DATE}-abcdef12`, 'sample-02'))]));
    const old = parsePathPuzzle({ ...sample('suture/sample-01'), id: 'sample-01', sample: true });
    const real = puzzleForDay(boardPuzzles(await day.dayPuzzles<SuturePathPuzzle>('suture', [old], TODAY)), dayNumber(TODAY))!;
    expect(real.id).toBe(`${DATE}-abcdef12`);
    const storage = memory();
    const started = { ...startPath(), found: [0, 2] };
    savePicclineBoard(old, DATE, started, storage);
    expect(loadPicclineSave(real, DATE, storage)).toBeNull();
    savePicclineBoard(real, DATE, { ...startPath(), found: [1] }, storage);
    expect(loadPicclineSave(old, DATE, storage)).toEqual(started);
    expect(loadPicclineSave(real, DATE, storage)?.found).toEqual([1]);
  });

  it("counts one result a day, the first, whichever puzzle it was", () => {
    const before: GameStats = recordResult([], { game: 'vialo', day: DATE, solved: true, tries: 4 });
    expect(recordResult(before, { game: 'vialo', day: DATE, solved: false, tries: 6 })).toEqual(before);
  });
});
