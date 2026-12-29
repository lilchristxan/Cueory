#!/usr/bin/env node
/**
 * content:load: puts the days' real puzzles and themes from Christian's private folder into the database (D-61). Run by
 * hand, never by a build. Steps for Christian: docs/CONTENT-HANDOFF.md.
 *
 *   npm run content:load <folder>                            dry run: checks every file, lists the rows, writes nothing
 *   npm run content:load -- <folder> --apply                 writes the approved ones to STAGING
 *   npm run content:load -- <folder> --apply --production    writes them to the live project
 *
 * Every file must pass content:check and the check the site itself makes (src/islands/puzzlefeed.ts), or nothing is
 * written. Only files that say "status": "approved" are loaded. Running it again is safe: a day already loaded is
 * replaced by what the file says now. No word, clue or answer is printed unless a file needs fixing.
 *
 * Environment (never arguments, never files), as for load-questions: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY (an
 * sb_secret_ key), CUEORY_STAGING_PROJECT_REF, and for --production CUEORY_PROD_PROJECT_REF.
 *
 * Exit code: 0 done or clean dry run, 1 refused or something to fix, 2 typed wrong.
 */
import './hooks.mjs';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { jsonFilesIn, readJson, repoRoot, shown } from './files.mjs';

const USAGE = 'Usage: npm run content:load <folder>   (options: -- <folder> --apply --production)';
const ROWS_A_REQUEST = 50;
const load = (path) => import(pathToFileURL(join(repoRoot, path)).href);

/** Any checkout of the public repository, not only this one: its package.json is named cueory. */
function inPublicRepository(path) {
  for (let dir = path; ; dir = dirname(dir)) {
    try {
      if (JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')).name === 'cueory') return true;
    } catch {
      // No package.json here: keep looking further up.
    }
    if (dirname(dir) === dir) return false;
  }
}

/** Every file as a database row, or what is wrong with it. Files that aren't a daily game's are left alone. */
async function rowsFrom(dir) {
  const { fileDay, gameFor } = await load('scripts/content/puzzles.ts');
  const { acceptPuzzle, acceptTheme } = await load('src/islands/puzzlefeed.ts');
  const games = { pillo: 'pulse', crossword: 'cueword', 'word path': 'suture' };
  const rows = [];
  const problems = [];
  for (const file of jsonFilesIn(dir)) {
    const folder = basename(dirname(file));
    const { data } = readJson(file);
    const game = { themes: 'theme', 'hello-cards': 'hello-cards' }[folder] ?? games[gameFor(relative(dir, file), data)];
    if (!game) continue;
    const day = fileDay(file);
    const level = game === 'cueword' ? data.level ?? '' : '';
    // The id holds a mark of the content, so a board saved half played is never put back on a changed puzzle.
    const id = [day, level, createHash('sha256').update(JSON.stringify(data)).digest('hex').slice(0, 8)].filter(Boolean).join('-');
    const board = game === 'cueword' || game === 'suture';
    const payload = { game, date: day, puzzle: board ? { ...data, id, sample: false } : data };
    const checked = game === 'theme' ? { ok: true, puzzle: acceptTheme(payload, day) } : acceptPuzzle(payload, day ?? '');
    const taken = rows.some((row) => row.day === day && row.game === game && row.level === level);
    let problem;
    if (!day) problem = 'name it after its day, for example 2026-12-29.json.';
    else if (!checked.ok) problem = checked.message;
    else if (!checked.puzzle) problem = 'it needs a "theme" of 1 to 40 characters and, if there is one, an "occasion" of 1 to 60.';
    else if (game === 'cueword' && !level) problem = 'say which "level" it is (easy, mid or hard).';
    else if (taken) problem = `another file is already ${game} ${level} for ${day}.`;
    if (problem) problems.push(`${shown(file)}:\n  fix: ${problem}`);
    else rows.push({ day, game, level, puzzle: checked.puzzle, status: data.status });
  }
  return { rows: rows.sort((a, b) => (a.day + a.game + a.level < b.day + b.game + b.level ? -1 : 1)), problems };
}

/** `deps` are the outside world, so tests can stand in for the environment and the database. */
export async function run(argv, { env, out, err, connect }) {
  let args;
  try {
    args = parseArgs({ args: argv, options: { apply: { type: 'boolean' }, production: { type: 'boolean' } }, allowPositionals: true });
  } catch {
    err(USAGE);
    return 2;
  }
  const { apply = false, production = false } = args.values;
  const folder = args.positionals.length === 1 ? resolve(args.positionals[0]) : '';
  if (!folder || !existsSync(folder) || !statSync(folder).isDirectory()) {
    err(folder ? `there is no folder at ${folder}.` : USAGE);
    return 2;
  }
  const dir = realpathSync(folder);
  if (inPublicRepository(dir)) {
    err('that folder is inside the Cueory repository, which is public. Real puzzles live only in your private folder. Nothing was read.');
    return 1;
  }

  const check = spawnSync(process.execPath, [join(repoRoot, 'scripts/content/check.mjs'), dir], { encoding: 'utf8' });
  const { rows, problems } = check.status === 0 ? await rowsFrom(dir) : { rows: [], problems: [] };
  if (check.status !== 0 || problems.length) {
    err(check.status === 0 ? problems.join('\n') : `${check.stdout}${check.stderr}`.trim());
    err('fix these first. Nothing was written.');
    return 1;
  }

  for (const { day, game, level, puzzle, status } of rows) {
    out(`${day}  ${`${game} ${level}`.padEnd(14)} ${String(JSON.stringify(puzzle).length).padStart(6)} bytes  ${status}`);
  }
  const ready = rows.filter((row) => row.status === 'approved').map(({ status, ...row }) => row);
  const days = new Set(rows.map((row) => row.day)).size;
  out(`rows: ${rows.length}, days: ${days}, approved: ${ready.length}. The others wait until their file says "status": "approved".`);
  if (!apply) {
    out('dry run: nothing was written. Add --apply to write the approved rows to staging.');
    return 0;
  }

  const { guard } = await load('scripts/load_questions.ts');
  const { connectionFrom, PROJECT_NAMES, redactor } = await load('scripts/import-batch/settings.ts');
  const project = guard(env, production);
  const settings = project.ok ? connectionFrom(env, project.project) : project;
  if (!settings.ok) {
    err(`${settings.reason} Nothing was written.`);
    return 1;
  }
  const client = await connect(settings.connection.url, settings.connection.key);
  for (let from = 0; from < ready.length; from += ROWS_A_REQUEST) {
    const { error } = await client.from('daily_puzzles').upsert(ready.slice(from, from + ROWS_A_REQUEST), { onConflict: 'day,game,level' });
    if (error) {
      err(redactor([settings.connection.key])(`stopped after ${from} rows: ${error.message}. It is safe to run the same command again.`));
      return 1;
    }
  }
  out(`${ready.length} rows written to ${PROJECT_NAMES[settings.connection.project]}.`);
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = await run(process.argv.slice(2), {
    env: process.env,
    out: (line) => console.log(line),
    err: (line) => console.error(line),
    connect: async (url, key) => {
      const { createClient } = await import('@supabase/supabase-js');
      return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
    },
  });
}
