/**
 * Loads approved questions from a private checkout of the question bank into Supabase, one concept per lesson.
 *
 *   npm run load-questions -- <bank-checkout>                          dry run, offline: counts per lesson, writes nothing
 *   npm run load-questions -- <bank-checkout> --apply                  writes to STAGING (questions stay drafts)
 *   npm run load-questions -- <bank-checkout> --apply --publish        writes and publishes (visible to signed-in students)
 *   npm run load-questions -- <bank-checkout> --apply --publish --production    the live project; needs CUEORY_PROD_PROJECT_REF
 *
 * Only questions with status "approved", a non-empty verified_by and two different names in signed_off_by are loaded,
 * and only after they pass the bank schema. The checkout must be outside this repository (it is public, D-75): the
 * command refuses a path inside it. Question text is never printed.
 *
 * Environment (never arguments, never files): SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY (an sb_secret_ key),
 * CUEORY_STAGING_PROJECT_REF, and for --production CUEORY_PROD_PROJECT_REF. The writing is the batch importer's
 * (scripts/import-batch): idempotent, a changed question becomes a new version, the answer key goes only into item_answers.
 *
 * Exit code: 0 done or clean dry run, 1 refused or stopped, 2 typed wrong.
 */
import { existsSync, realpathSync, statSync } from 'node:fs';
import { relative, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { applyPlan, ImportFailure, loadSnapshot, type DbClient } from './import-batch/db.ts';
import { buildPlan, describePlan, emptySnapshot, itemUuid, planIsEmpty, type Snapshot } from './import-batch/plan.ts';
import { connectionFrom, PROJECT_NAMES, redactor } from './import-batch/settings.ts';
import { selectApproved } from './load-questions/bank.ts';

export interface Deps {
  env: Record<string, string | undefined>;
  out: (line: string) => void;
  err: (line: string) => void;
  connect: (url: string, key: string) => Promise<DbClient>;
}

const USAGE = 'Usage: npm run load-questions -- <bank-checkout> [--apply] [--publish] [--production]';
const REPO_ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const OPTIONS = {
  apply: { type: 'boolean', default: false },
  publish: { type: 'boolean', default: false },
  production: { type: 'boolean', default: false },
} as const;
const REF = /^[a-z0-9]{20}$/;

export async function run(argv: string[], deps: Deps): Promise<number> {
  const hide = redactor([deps.env.SUPABASE_SERVICE_ROLE_KEY]);
  const out = (line = '') => deps.out(hide(line));
  const err = (line: string) => deps.err(hide(line));
  try {
    return await load(argv, deps, out, err);
  } catch (e) {
    err(`Stopped by an unexpected error: ${e instanceof Error ? e.message.slice(0, 300) : 'unknown'}. It is safe to run the same command again.`);
    return 1;
  }
}

/** The project the address points at must be the one named by the matching ref variable. Never prints a key. */
export function guard(env: Deps['env'], production: boolean): { ok: true; project: 'staging' | 'prod' } | { ok: false; reason: string } {
  const staging = env.CUEORY_STAGING_PROJECT_REF?.trim() ?? '';
  const prod = env.CUEORY_PROD_PROJECT_REF?.trim() ?? '';
  const url = env.SUPABASE_URL?.trim() ?? '';
  if (!REF.test(staging)) return { ok: false, reason: 'CUEORY_STAGING_PROJECT_REF must be set to the staging project\'s 20-character ref.' };
  if (prod !== '' && (!REF.test(prod) || prod === staging)) return { ok: false, reason: 'CUEORY_PROD_PROJECT_REF, when set, must be the live project\'s 20-character ref and differ from staging\'s.' };
  if (production) {
    if (prod === '') return { ok: false, reason: '--production needs CUEORY_PROD_PROJECT_REF set to the live project\'s ref.' };
    if (url !== `https://${prod}.supabase.co`) return { ok: false, reason: '--production was given, but SUPABASE_URL is not the live project\'s address.' };
    return { ok: true, project: 'prod' };
  }
  if (url !== `https://${staging}.supabase.co`) {
    return { ok: false, reason: 'SUPABASE_URL is not the staging project\'s address (CUEORY_STAGING_PROJECT_REF). To write to the live project, add --production deliberately.' };
  }
  return { ok: true, project: 'staging' };
}

async function load(argv: string[], deps: Deps, out: (line?: string) => void, err: (line: string) => void): Promise<number> {
  let args: ReturnType<typeof parseArgs<{ args: string[]; allowPositionals: true; options: typeof OPTIONS }>>;
  try { args = parseArgs({ args: argv, allowPositionals: true, options: OPTIONS }); } catch { err(USAGE); return 2; }
  if (args.positionals.length !== 1) { err(USAGE); return 2; }
  const { apply, publish, production } = args.values;
  const dir = resolve(args.positionals[0]!);
  if (!existsSync(dir) || !statSync(dir).isDirectory()) { err(`There is no folder at ${dir}.`); return 2; }
  const rel = relative(REPO_ROOT, realpathSync(dir));
  if (rel === '' || (!rel.startsWith('..') && !rel.startsWith(sep) && !/^[a-zA-Z]:/.test(rel))) {
    err('That folder is inside the Cueory repository, which is public. Use a separate checkout of the private question bank. Nothing was read.');
    return 1;
  }

  const sel = selectApproved(dir);
  out(`Bank: ${dir}`);
  out('Lesson          file questions  approved  loadable  skipped');
  for (const l of sel.lessons) {
    const skipped = Object.entries(l.skipped).map(([why, n]) => `${n} ${why}`).join('; ');
    out(`  ${l.lesson.padEnd(10)} ${String(l.total).padStart(9)} ${String(l.approved).padStart(9)} ${String(l.loaded).padStart(9)}  ${skipped || '-'}`);
  }
  out(`Total: ${sel.items.length} question(s) in ${sel.concepts.size} lesson(s) can be loaded.`);
  if (sel.problems.length) {
    err('These must be fixed in the question bank first, so nothing was written:');
    for (const p of sel.problems) err(`  - ${p}`);
    return 1;
  }
  if (!sel.items.length) { err('No question is approved, verified and signed off by two different writers, so there is nothing to load.'); return apply ? 1 : 0; }

  let snapshot: Snapshot = emptySnapshot();
  let client: DbClient | undefined;
  if (apply) {
    const g = guard(deps.env, production);
    if (!g.ok) { err(`${g.reason} Nothing was written.`); return 1; }
    const settings = connectionFrom(deps.env, g.project);
    if (!settings.ok) { err(`Can't connect: ${settings.reason} Nothing was written.`); return 1; }
    const { connection } = settings;
    out(`Project: ${connection.project} (${PROJECT_NAMES[connection.project]}) at ${connection.url}`);
    try {
      client = await deps.connect(connection.url, connection.key);
      const unique = (v: string[]) => [...new Set(v)];
      snapshot = await loadSnapshot(client, {
        conceptSlugs: unique(sel.items.map(i => i.conceptId)), sourceSlugs: [...sel.sources.keys()], itemIds: sel.items.map(i => bankUuid(i.id)),
      });
    } catch (e) {
      err(`Stopped while ${e instanceof ImportFailure ? e.step : 'connecting'}: ${describe(e)} Nothing was written.`);
      return 1;
    }
  } else {
    out('Dry run: no database was looked at, so everything is shown as new.');
  }

  const plan = buildPlan(sel.items, { concepts: sel.concepts, sources: sel.sources }, snapshot, { publish });
  out();
  for (const line of describePlan(plan).slice(0, describePlan(plan).indexOf(''))) out(line);
  out(`Only the primary source of each question is kept (the database holds one source per version); the other sources, page numbers and the "correct" rationale are not stored.`);
  if (plan.problems.length) {
    err('The database would refuse these, so nothing was written:');
    for (const p of plan.problems) err(`  - ${p}`);
    return 1;
  }
  if (!apply) { out('Nothing was written. To write to staging, run the same command with --apply (add --publish to make the questions visible).'); return 0; }
  if (planIsEmpty(plan)) { out('Nothing to write: the database already matches the bank.'); return 0; }
  try {
    out('Writing:');
    await applyPlan(client!, plan, snapshot, out);
  } catch (e) {
    err(`Stopped while ${e instanceof ImportFailure ? e.step : 'writing'}: ${describe(e)} Questions listed above were written. It is safe to run the same command again.`);
    return 1;
  }
  out('Done.');
  return 0;
}

/** The item uuid. The bank's question ids are the importer's batch item ids (same derivation, one place). */
const bankUuid = (id: string): string => itemUuid(id);

function describe(e: unknown): string {
  if (e instanceof ImportFailure) {
    if (e.code === 'network') return `could not reach the project (${e.message}).`;
    if (e.code === '42501' || /invalid api key|unauthorized|jwt/i.test(e.message)) return 'the project refused the key.';
    return `${e.message}${e.code ? ` (code ${e.code})` : ''}.`;
  }
  return e instanceof Error ? `${e.message.slice(0, 300)}.` : 'an unexpected error.';
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = await run(process.argv.slice(2), {
    env: process.env,
    out: line => console.log(line),
    err: line => console.error(line),
    connect: async (url, key) => {
      const { createClient } = await import('@supabase/supabase-js');
      return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } }) as unknown as DbClient;
    },
  });
}
