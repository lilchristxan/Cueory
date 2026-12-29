import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { run } from '../../scripts/content/load.mjs';

/** content:load, the hand-run loader (D-61). The "real" puzzles are public samples in a throwaway folder; the database is a stand-in. */
const root = fileURLToPath(new URL('../..', import.meta.url));
const sample = (path: string) => JSON.parse(readFileSync(join(root, 'content/games', `${path}.json`), 'utf8'));
const REF = 'abcdefghijklmnopqrst';
const LIVE = 'tsrqponmlkjihgfedcba';
const KEY = 'sb_secret_abcdefghijklmnopqrstuvwxyz';
const staging = { SUPABASE_URL: `https://${REF}.supabase.co`, SUPABASE_SERVICE_ROLE_KEY: KEY, CUEORY_STAGING_PROJECT_REF: REF };

let folder: string;
const put = (path: string, data: unknown) => {
  const file = join(folder, 'games', path);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, typeof data === 'string' ? data : JSON.stringify(data));
};
beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'cueory-private-'));
  put('themes/2026-12-29.json', { status: 'approved', theme: 'sample theme', occasion: 'a sample day', sudoku: 'not loaded' });
  put('pulse/2026-12-29.json', { ...sample('pulse/sample-01'), status: 'approved' });
  put('cueword/2026-12-29-easy.json', { ...sample('cueword/sample-07'), status: 'approved' });
  put('suture/2026-12-29.json', { ...sample('suture/sample-02'), status: 'approved' });
  put('hello-cards/2026-12-29.json', { status: 'approved', starters: [{ id: 'patient-2026-12-29', category: 'patients', depth: 'small', text: 'A stand-in question?' }] });
  put('pulse/2026-12-30.json', { ...sample('pulse/sample-02'), status: 'draft' });
});
afterEach(() => rmSync(folder, { recursive: true, force: true }));

async function loader(argv: string[], env: Record<string, string> = {}, reply: { error: { message: string } | null } = { error: null }) {
  const printed: string[] = [];
  const upsert = vi.fn(async (_rows: Record<string, unknown>[], _options: unknown) => reply);
  const from = vi.fn((_table: string) => ({ upsert }));
  const connect = vi.fn(async (_url: string, _key: string) => ({ from }));
  const code = await run(argv, { env, out: (line: string) => printed.push(line), err: (line: string) => printed.push(line), connect });
  return { code, text: printed.join('\n'), connect, from, upsert };
}

// Every run starts content:check as its own process, so a busy machine needs more than the usual five seconds.
describe('content:load', { timeout: 60_000 }, () => {
  it('is a dry run by default: lists every row, says what waits, and never connects', async () => {
    const { code, text, connect } = await loader([folder], staging);
    expect(code).toBe(0);
    expect(text.split('\n').filter((line) => line.startsWith('2026-')).map((line) => line.replace(/\s+\d+ bytes\s+/, ' | '))).toEqual([
      '2026-12-29  cueword easy | approved', '2026-12-29  hello-cards | approved', '2026-12-29  pulse | approved',
      '2026-12-29  suture | approved', '2026-12-29  theme | approved', '2026-12-30  pulse | draft',
    ]);
    expect(text).toContain('rows: 6, days: 2, approved: 5.');
    expect(text).toContain('dry run: nothing was written');
    expect(connect).not.toHaveBeenCalled();
    // No word, clue, answer or key in what it prints.
    expect(text).not.toMatch(/grace|candy|FRESHFRUIT|fruit bowl|stand-in|sample theme|sb_secret/i);
  });

  it('writes the approved rows to staging as the site reads them, and leaves drafts out', async () => {
    const { code, text, connect, from, upsert } = await loader([folder, '--apply'], staging);
    expect(code).toBe(0);
    expect(connect).toHaveBeenCalledWith(staging.SUPABASE_URL, KEY);
    expect(from).toHaveBeenCalledWith('daily_puzzles');
    expect(upsert).toHaveBeenCalledTimes(1);
    const [rows, options] = upsert.mock.calls[0]!;
    expect(options).toEqual({ onConflict: 'day,game,level' });
    expect(rows.map(({ day, game, level }) => [day, game, level])).toEqual([
      ['2026-12-29', 'cueword', 'easy'], ['2026-12-29', 'hello-cards', ''], ['2026-12-29', 'pulse', ''], ['2026-12-29', 'suture', ''], ['2026-12-29', 'theme', ''],
    ]);
    const puzzle = Object.fromEntries(rows.map((row) => [row.game, row.puzzle])) as Record<string, Record<string, unknown>>;
    expect(puzzle.pulse).toEqual({ word: 'grace', cue: sample('pulse/sample-01').cue });
    expect(puzzle.theme).toEqual({ theme: 'sample theme', occasion: 'a sample day' });
    expect(puzzle.cueword).toMatchObject({ id: expect.stringMatching(/^2026-12-29-easy-[0-9a-f]{8}$/), sample: false, level: 'easy' });
    expect(puzzle.suture).toMatchObject({ id: expect.stringMatching(/^2026-12-29-[0-9a-f]{8}$/), sample: false, format: 'path' });
    expect(text).toContain('5 rows written to cueory-staging.');
    expect(text).not.toContain(KEY);
  });

  it('gives a changed puzzle a new id, so half-played progress never lands on it', async () => {
    const id = async () => ((await loader([folder, '--apply'], staging)).upsert.mock.calls[0]![0].find((row) => row.game === 'suture')!.puzzle as { id: string }).id;
    const before = await id();
    expect(await id()).toBe(before);
    put('suture/2026-12-29.json', { ...sample('suture/sample-03'), status: 'approved' });
    expect(await id()).not.toBe(before);
  });

  it('refuses any folder inside a checkout of the public repository, before reading it', async () => {
    for (const inside of [join(root, 'content'), root]) {
      const { code, text } = await loader([inside, '--apply'], staging);
      expect(code).toBe(1);
      expect(text).toContain('inside the Cueory repository, which is public');
    }
    // Another clone, somewhere else on the computer.
    writeFileSync(join(folder, 'package.json'), '{ "name": "cueory" }');
    expect(await loader([join(folder, 'games')])).toMatchObject({ code: 1, text: expect.stringContaining('Nothing was read.') });
  });

  it.each<[string, string, unknown, string]>([
    ['a file content:check refuses', 'pulse/2026-12-31.json', { status: 'approved', word: 'toolong', cue: 'a sample' }, 'pillo-length'],
    ['a file with no day in its name', 'pulse/word.json', { ...sample('pulse/sample-03'), status: 'approved' }, 'name it after its day'],
    ['a theme without a name', 'themes/2026-12-31.json', { status: 'approved', occasion: 'a sample day' }, 'it needs a "theme"'],
    ['a hello card that is no question', 'hello-cards/2026-12-31.json', { status: 'approved', starters: [{ id: 'patient-1', category: 'patients', depth: 'small', text: 'No question.' }] }, 'starter 1 must be a question'],
    ['a crossword with no level', 'cueword/2026-12-31.json', { ...sample('cueword/sample-01'), status: 'approved' }, 'say which "level" it is'],
    ['a second file for one day', 'pulse/2026-12-29-again.json', { ...sample('pulse/sample-03'), status: 'approved' }, 'another file is already pulse'],
  ])('writes nothing at all when there is %s', async (_name, path, data, message) => {
    put(path, data);
    const { code, text, connect } = await loader([folder, '--apply'], staging);
    expect(code).toBe(1);
    expect(text).toContain(message);
    expect(text).toContain('Nothing was written.');
    expect(connect).not.toHaveBeenCalled();
  });

  it('needs the right project and a secret key, and never prints the key', async () => {
    const cases: [string[], Record<string, string>, string][] = [
      [['--apply'], {}, 'CUEORY_STAGING_PROJECT_REF must be set'],
      [['--apply'], { ...staging, SUPABASE_URL: `https://${LIVE}.supabase.co` }, "is not the staging project's address"],
      [['--apply'], { ...staging, SUPABASE_SERVICE_ROLE_KEY: '' }, 'SUPABASE_SERVICE_ROLE_KEY is not set'],
      [['--apply', '--production'], staging, '--production needs CUEORY_PROD_PROJECT_REF'],
    ];
    for (const [options, env, message] of cases) {
      const { code, text, connect } = await loader([folder, ...options], env);
      expect(code).toBe(1);
      expect(text).toContain(message);
      expect(text).not.toContain(KEY);
      expect(connect).not.toHaveBeenCalled();
    }
    const live = { ...staging, SUPABASE_URL: `https://${LIVE}.supabase.co`, CUEORY_PROD_PROJECT_REF: LIVE };
    expect(await loader([folder, '--apply', '--production'], live)).toMatchObject({ code: 0, text: expect.stringContaining('rows written to cueory-prod.') });
  });

  it('says so when the database refuses, without the key', async () => {
    const { code, text } = await loader([folder, '--apply'], staging, { error: { message: `sample refusal ${KEY}` } });
    expect(code).toBe(1);
    expect(text).toContain('stopped after 0 rows: sample refusal [hidden]');
  });

  it('runs from the command line, and says how when it is typed wrong', () => {
    const cli = (...args: string[]) => spawnSync(process.execPath, [join(root, 'scripts/content/load.mjs'), ...args], { encoding: 'utf8', env: { ...process.env, ...staging } });
    const dry = cli(folder);
    expect([dry.status, dry.stdout.trim().split('\n').at(-1)]).toEqual([0, 'dry run: nothing was written. Add --apply to write the approved rows to staging.']);
    for (const wrong of [cli(), cli(folder, '--force'), cli(join(folder, 'missing'))]) expect(wrong.status).toBe(2);
  });
});

describe('content:load with one file', { timeout: 60_000 }, () => {
  it('loads a folder that holds only a theme, or only a day of hello cards', async () => {
    for (const keep of ['themes', 'hello-cards']) {
      for (const other of ['themes', 'pulse', 'cueword', 'suture', 'hello-cards'].filter((name) => name !== keep)) rmSync(join(folder, 'games', other), { recursive: true, force: true });
      expect(await loader([folder], staging)).toMatchObject({ code: 0, text: expect.stringContaining('rows: 1, days: 1, approved: 1.') });
      put('hello-cards/2026-12-29.json', { status: 'approved', starters: [{ id: 'patient-2026-12-29', category: 'patients', depth: 'small', text: 'A stand-in question?' }] });
    }
  });
});
