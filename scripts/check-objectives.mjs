#!/usr/bin/env node
/**
 * Checks Med-Surg Render learning objectives and coverage across script sections,
 * study items, case steps, and questions.
 *
 *   node scripts/check-objectives.mjs
 *   node scripts/check-objectives.mjs <bundle.json>
 *   node scripts/check-objectives.mjs --bundle <bundle.json>
 *   node scripts/check-objectives.mjs --objectives <file> [--script <file>] [--study <file>] [--case <file>] [--questions <file>]
 *
 * Exit code: 0 valid & full coverage, 1 problems found, 2 invalid CLI usage or missing file.
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { THINKING_LEVELS } from '../src/islands/adaptive-learning/module-tags.ts';

export const BLOOM_LEVELS = THINKING_LEVELS;

const DEFAULT_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DEFAULT_SAMPLE_BUNDLE = join(DEFAULT_ROOT, 'content', 'samples', 'objectives.sample.json');
const OBJECTIVE_ID_REGEX = /^[A-Za-z0-9]+(?:-[A-Za-z0-9]+)*$/;
const BLOOM_SET = new Set(BLOOM_LEVELS);

const USAGE = [
  'Usage:',
  '  node scripts/check-objectives.mjs [<bundle.json>]',
  '  node scripts/check-objectives.mjs --bundle <bundle.json>',
  '  node scripts/check-objectives.mjs --objectives <file> [--script <file>] [--study <file>] [--case <file>] [--questions <file>]',
].join('\n');

const isRecord = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
const nonEmptyString = (value) => (typeof value === 'string' ? value.trim() : '');

/**
 * Validate an array of objective definitions (`id`, `module`, `bloom`, `wording`).
 * @param {unknown} objectives
 * @param {{ module?: string }} [options]
 * @returns {{ validIds: Set<string>, problems: string[] }}
 */
export function validateObjectives(objectives, options = {}) {
  const problems = [];
  const validIds = new Set();

  if (!Array.isArray(objectives) || objectives.length === 0) {
    problems.push('objectives must be a non-empty array');
    return { validIds, problems };
  }

  const expectedModule = nonEmptyString(options.module);

  objectives.forEach((raw, index) => {
    const label = `objective[${index}]`;
    if (!isRecord(raw)) {
      problems.push(`${label} must be an object`);
      return;
    }

    const id = nonEmptyString(raw.id);
    const mod = nonEmptyString(raw.module);
    const bloom = nonEmptyString(raw.bloom);
    const wording = nonEmptyString(raw.wording);

    if (!id) {
      problems.push(`${label} is missing id`);
    } else if (!OBJECTIVE_ID_REGEX.test(id)) {
      problems.push(`${label} has invalid id "${id}" (use letters, digits, and dashes only)`);
    } else if (validIds.has(id)) {
      problems.push(`duplicate objective id "${id}"`);
    } else {
      validIds.add(id);
    }

    const ref = id ? `objective "${id}"` : label;
    if (!mod) {
      problems.push(`${ref} is missing module`);
    } else if (expectedModule && mod !== expectedModule) {
      problems.push(`${ref} belongs to module "${mod}", expected "${expectedModule}"`);
    }

    if (!BLOOM_SET.has(bloom)) {
      problems.push(`${ref} has invalid bloom "${String(raw.bloom ?? '')}" (expected one of: ${BLOOM_LEVELS.join(', ')})`);
    }

    if (!wording) {
      problems.push(`${ref} is missing wording`);
    }
  });

  return { validIds, problems };
}

/**
 * Extract declared objective IDs from a script section, study item, case step, or question.
 * Supports `objectiveId`, `objectiveIds`, `lo`, and `objectives`.
 * @param {unknown} item
 * @returns {{ ids: string[], problems: string[] }}
 */
export function extractObjectiveIds(item) {
  if (!isRecord(item)) return { ids: [], problems: ['item must be an object'] };

  const rawValues = [];
  const problems = [];

  if ('objectiveId' in item && item.objectiveId !== undefined) {
    if (typeof item.objectiveId !== 'string') problems.push('objectiveId must be a string');
    else rawValues.push(item.objectiveId);
  }
  if ('lo' in item && item.lo !== undefined) {
    if (typeof item.lo !== 'string') problems.push('lo must be a string');
    else rawValues.push(item.lo);
  }
  for (const field of ['objectiveIds', 'objectives']) {
    if (field in item && item[field] !== undefined) {
      if (!Array.isArray(item[field])) {
        problems.push(`${field} must be an array of strings`);
      } else {
        for (const entry of item[field]) {
          if (typeof entry !== 'string') problems.push(`${field} entries must be strings`);
          else rawValues.push(entry);
        }
      }
    }
  }

  const ids = [];
  const seen = new Set();
  for (const val of rawValues) {
    const trimmed = val.trim();
    if (!trimmed) {
      problems.push('contains an empty objective reference');
      continue;
    }
    if (!seen.has(trimmed)) {
      seen.add(trimmed);
      ids.push(trimmed);
    }
  }

  return { ids, problems };
}

const ARTIFACT_CATEGORIES = [
  { key: 'scriptSections', label: 'script section', role: 'teaching' },
  { key: 'studyItems', label: 'study item', role: 'teaching' },
  { key: 'caseSteps', label: 'case step', role: 'testing' },
  { key: 'questions', label: 'question', role: 'testing' },
];

/**
 * Verify that all artifacts reference valid objectives and every objective has both
 * teaching coverage (script section or study item) and testing coverage (case step or question).
 * @param {{
 *   module?: string,
 *   objectives: unknown[],
 *   scriptSections?: unknown[],
 *   studyItems?: unknown[],
 *   caseSteps?: unknown[],
 *   questions?: unknown[],
 * }} input
 */
export function checkObjectivesCoverage(input) {
  if (!isRecord(input)) {
    return {
      ok: false,
      problems: ['input must be an object'],
      coverage: {},
      counts: { objectives: 0, scriptSections: 0, studyItems: 0, caseSteps: 0, questions: 0 },
    };
  }

  const { validIds, problems } = validateObjectives(input.objectives, { module: input.module });

  /** @type {Record<string, { scriptSections: number, studyItems: number, caseSteps: number, questions: number, teaching: number, testing: number }>} */
  const coverage = {};
  for (const id of validIds) {
    coverage[id] = { scriptSections: 0, studyItems: 0, caseSteps: 0, questions: 0, teaching: 0, testing: 0 };
  }

  const counts = {
    objectives: validIds.size,
    scriptSections: 0,
    studyItems: 0,
    caseSteps: 0,
    questions: 0,
  };

  for (const { key, label, role } of ARTIFACT_CATEGORIES) {
    const items = input[key] ?? [];
    if (!Array.isArray(items)) {
      problems.push(`${key} must be an array`);
      continue;
    }
    counts[key] = items.length;

    items.forEach((item, index) => {
      const itemId = isRecord(item) && nonEmptyString(item.id) ? `"${nonEmptyString(item.id)}"` : `#${index + 1}`;
      const { ids, problems: extractProblems } = extractObjectiveIds(item);

      for (const msg of extractProblems) {
        problems.push(`${label} ${itemId} ${msg}`);
      }

      if (ids.length === 0 && extractProblems.length === 0) {
        problems.push(`${label} ${itemId} lacks an objective`);
        return;
      }

      for (const objId of ids) {
        if (!validIds.has(objId)) {
          problems.push(`${label} ${itemId} references unknown objective "${objId}"`);
          continue;
        }
        coverage[objId][key] += 1;
        coverage[objId][role] += 1;
      }
    });
  }

  for (const id of validIds) {
    const entry = coverage[id];
    if (entry.teaching === 0) {
      problems.push(`objective "${id}" lacks teaching coverage (needs at least one script section or study item)`);
    }
    if (entry.testing === 0) {
      problems.push(`objective "${id}" lacks testing coverage (needs at least one case step or question)`);
    }
  }

  return {
    ok: problems.length === 0,
    problems,
    coverage,
    counts,
  };
}

function readJsonFile(filePath) {
  return JSON.parse(readFileSync(filePath, 'utf8'));
}

function extractArray(parsed, candidateKeys) {
  if (Array.isArray(parsed)) return parsed;
  if (isRecord(parsed)) {
    for (const key of candidateKeys) {
      if (key in parsed) return parsed[key];
    }
  }
  return [];
}

/**
 * Load a single bundle JSON file and run coverage validation.
 * @param {string} bundlePath
 */
export function checkObjectivesBundleFile(bundlePath) {
  const parsed = readJsonFile(bundlePath);
  return checkObjectivesCoverage(parsed);
}

/**
 * Load separate JSON files for objectives and artifacts and run coverage validation.
 * @param {{
 *   objectivesPath: string,
 *   scriptPath?: string,
 *   studyPath?: string,
 *   casePath?: string,
 *   questionsPath?: string,
 * }} paths
 */
export function checkObjectivesSeparateFiles(paths) {
  const objParsed = readJsonFile(paths.objectivesPath);
  const objectives = extractArray(objParsed, ['objectives']);
  const mod = isRecord(objParsed) ? objParsed.module : undefined;

  const scriptSections = paths.scriptPath
    ? extractArray(readJsonFile(paths.scriptPath), ['scriptSections', 'sections'])
    : [];
  const studyItems = paths.studyPath
    ? extractArray(readJsonFile(paths.studyPath), ['studyItems', 'items', 'cards'])
    : [];
  const caseSteps = paths.casePath
    ? extractArray(readJsonFile(paths.casePath), ['caseSteps', 'steps'])
    : [];
  const questions = paths.questionsPath
    ? extractArray(readJsonFile(paths.questionsPath), ['questions', 'items'])
    : [];

  return checkObjectivesCoverage({
    module: mod,
    objectives,
    scriptSections,
    studyItems,
    caseSteps,
    questions,
  });
}

function failCli(message) {
  console.error(message);
  process.exit(2);
}

function runCli() {
  let args;
  try {
    args = parseArgs({
      options: {
        bundle: { type: 'string' },
        objectives: { type: 'string' },
        script: { type: 'string' },
        study: { type: 'string' },
        case: { type: 'string' },
        questions: { type: 'string' },
        help: { type: 'boolean', short: 'h' },
      },
      allowPositionals: true,
    });
  } catch {
    failCli(USAGE);
  }

  if (args.values.help) {
    console.log(USAGE);
    process.exit(0);
  }

  const { bundle, objectives, script, study, case: caseFile, questions } = args.values;
  if (bundle && args.positionals.length > 0) {
    failCli(`Use either --bundle or a positional path, not both.\n${USAGE}`);
  }
  if ((bundle || args.positionals.length > 0) && objectives) {
    failCli(`Use either a bundle file or --objectives, not both.\n${USAGE}`);
  }

  let result;
  if (objectives) {
    const paths = {
      objectivesPath: resolve(objectives),
      scriptPath: script ? resolve(script) : undefined,
      studyPath: study ? resolve(study) : undefined,
      casePath: caseFile ? resolve(caseFile) : undefined,
      questionsPath: questions ? resolve(questions) : undefined,
    };
    for (const p of Object.values(paths)) {
      if (p && !existsSync(p)) failCli(`File not found: ${p}`);
    }
    result = checkObjectivesSeparateFiles(paths);
  } else {
    const target = resolve(bundle ?? args.positionals[0] ?? DEFAULT_SAMPLE_BUNDLE);
    if (!existsSync(target)) failCli(`File not found: ${target}`);
    result = checkObjectivesBundleFile(target);
  }

  if (!result.ok) {
    console.error(`Objectives check failed (${result.problems.length} ${result.problems.length === 1 ? 'problem' : 'problems'}):`);
    for (const problem of result.problems) console.error(`  - ${problem}`);
    process.exit(1);
  }

  console.log(
    `Objectives valid: ${result.counts.objectives} objectives covered by ` +
      `${result.counts.scriptSections} script sections, ${result.counts.studyItems} study items, ` +
      `${result.counts.caseSteps} case steps, ${result.counts.questions} questions.`,
  );
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))) {
  runCli();
}
