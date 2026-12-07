#!/usr/bin/env node
/**
 * Checks Cueory content files and folders (CSV and JSON) against the schemas in src/content.config.ts and the seed
 * formats in /content, printing one plain-English line per problem.
 *
 *   npm run check-content                           checks this repository's content/ folder and lesson map
 *   npm run check-content <path> [more paths...]    checks any CSV/JSON file or content folder
 *   node scripts/check-content.mjs --content <dir>  checks a content root folder (tests use this)
 *   node scripts/check-content.mjs --map <csv>      uses another lesson map
 *
 * Exit code: 0 no problems, 1 problems found, 2 the command was typed wrong or the path does not exist.
 */
import './content/hooks.mjs';
import { existsSync, statSync } from 'node:fs';
import { basename, dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

const root = fileURLToPath(new URL('..', import.meta.url));
const USAGE = [
  'Usage:',
  '  npm run check-content <file or folder>',
  '  node scripts/check-content.mjs [--content <folder>] [--map <lesson-map.csv>]',
].join('\n');

function fail(message) {
  console.error(message);
  process.exit(2);
}

let args;
try {
  args = parseArgs({
    options: {
      content: { type: 'string' },
      map: { type: 'string' },
      help: { type: 'boolean', short: 'h' },
    },
    allowPositionals: true,
  });
} catch {
  fail(USAGE);
}

if (args.values.help) {
  console.log(USAGE);
  process.exit(0);
}

if (args.values.content && args.positionals.length > 0) {
  fail(`Use either --content <folder> or a path, not both.\n${USAGE}`);
}

const mapFile = resolve(args.values.map ?? join(root, 'docs/curriculum/medsurg-lesson-map.csv'));
const cwd = process.cwd();
const load = (path) => import(pathToFileURL(join(root, path)).href);

if (args.positionals.length === 0) {
  const contentDir = resolve(args.values.content ?? join(root, 'content'));
  if (!existsSync(contentDir)) fail(`There is no content folder at ${contentDir}.`);
  if (!existsSync(mapFile)) fail(`There is no lesson map at ${mapFile}.`);

  const { validateContentTree } = await load('scripts/check-content/validate.ts');
  const result = await validateContentTree(contentDir, mapFile, cwd);
  const label = relative(dirname(contentDir), contentDir).split(sep).join('/') || 'content';
  console.log(`checked ${result.checked} ${result.checked === 1 ? 'file' : 'files'} in ${label}`);
  if (result.problems.length) {
    console.log(`${result.problems.length} ${result.problems.length === 1 ? 'problem' : 'problems'} to fix:`);
    for (const problem of result.problems) console.log(`  ${problem}`);
  } else {
    console.log('no problems found');
  }
  console.log('');
  for (const line of result.reportLines) console.log(line);
  process.exit(result.problems.length ? 1 : 0);
}

for (const target of args.positionals) {
  const abs = resolve(cwd, target);
  if (!existsSync(abs)) {
    fail(`There is no file or folder at ${target}. Check the spelling and try again.`);
  }
}
if (args.values.map && !existsSync(mapFile)) fail(`There is no lesson map at ${mapFile}.`);

const { validateTargets } = await load('scripts/check-content/validate.ts');
const result = await validateTargets(args.positionals, { mapFile, cwd });
if (result.emptyMessage) fail(result.emptyMessage);

const targetLabel = (() => {
  if (args.positionals.length > 1) return `${args.positionals.length} paths`;
  const abs = resolve(cwd, args.positionals[0]);
  const rel = relative(cwd, abs).split(sep).join('/');
  if (statSync(abs).isFile()) return rel && !rel.startsWith('..') ? rel : basename(abs);
  return rel && !rel.startsWith('..') ? rel : basename(abs) || abs;
})();

console.log(
  args.positionals.length === 1 && statSync(resolve(cwd, args.positionals[0])).isFile()
    ? `checked ${result.checked} file (${targetLabel})`
    : `checked ${result.checked} ${result.checked === 1 ? 'file' : 'files'} in ${targetLabel}`,
);
if (result.problems.length) {
  console.log(`${result.problems.length} ${result.problems.length === 1 ? 'problem' : 'problems'} to fix:`);
  for (const problem of result.problems) console.log(`  ${problem}`);
} else {
  console.log('no problems found');
}
if (result.reportLines.length) {
  console.log('');
  for (const line of result.reportLines) console.log(line);
}
process.exit(result.problems.length ? 1 : 0);
