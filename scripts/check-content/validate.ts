/**
 * Shared validation engine for `npm run check-content`.
 * Reuses existing schemas in src/content.config.ts and parsers across src/ and scripts/ instead of duplicating rules.
 */
import { createHash } from 'node:crypto';
import { existsSync, globSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { basename, dirname, join, relative, resolve, sep } from 'node:path';
import { NOT_SUPPORTED, referenceRuns } from '../../src/islands/anatomyfunction.ts';
import { parseIdeas } from '../../src/islands/breakideas.ts';
import { parseLessonMap } from '../../src/islands/lessonmap.ts';
import { collections } from '../../src/content.config.ts';
import { statSampleSchema } from '../../src/content/game-schemas.ts';
import { objectivesProblems } from '../../src/content/objectives-schema.ts';
import { parseGloveMessages } from '../../src/content/glove-messages.ts';
import { manifestProblems, type ImageManifest } from '../../src/images/sources.ts';
import { boardProblems } from '../../src/lessons/board.ts';
import { buildCatalog, contentEntryId, type CompanionFile, type LessonFile } from '../../src/lessons/catalog.ts';
import { BLOCK_COLUMNS, OBJECTIVE_COLUMNS, parseCurriculumV4, parseV4Directory } from '../../src/lessons/curriculum-v4.ts';
import { modulePathSchema } from '../../src/lessons/module-path.ts';
import { loadModulePaths } from '../../src/lessons/module-sources.ts';
import { ACTIVITY_IDS, type PracticeSamples } from '../../src/lib/math-board/problems.ts';
import { validateSamples as validateMathCases } from '../../src/lib/medkit/casestudy.ts';
import { TECHNIQUES, THINKING_LEVELS } from '../../src/islands/adaptive-learning/module-tags.ts';
import {
  checkBatch, FACT_COLUMNS, ITEM_COLUMNS, KEY_COLUMNS, linkProblem, REVIEWER_COLUMNS, SOURCE_COLUMNS, type BatchInput,
} from '../check-batch/check.ts';
import { CsvError, parseCsv as parseStrictCsv, parseRows, type CsvRow } from '../check-batch/csv.ts';
import { buildFromSheet, parseCsv as parseSheetCsv, readSheet, sheetGame } from '../content/csv.ts';
import { puzzleFindings } from '../content/puzzles.ts';
import { checkObjectivesCoverage } from '../check-objectives.mjs';
import { csvProblems, fileProblems, lessonReport, type Issue, type ReadFile } from './report.ts';

export const repoRoot = resolve(import.meta.dirname, '../..');

export interface ValidationResult {
  checked: number;
  problems: string[];
  reportLines: string[];
  emptyMessage?: string;
}

interface ParsedCsvRow {
  line: number;
  values: Record<string, string>;
  cells: string[];
}

interface ParsedCsvTable {
  header: string[];
  rows: ParsedCsvRow[];
  structureProblems: string[];
}

interface RuntimeZodSchema {
  safeParseAsync: (val: unknown) => Promise<{ success: boolean; error?: { issues: Issue[] } }>;
  shape?: Record<string, RuntimeZodSchema>;
}

function collectionSchema(name: keyof typeof collections): RuntimeZodSchema | undefined {
  const schema = (collections[name] as { schema?: unknown }).schema;
  if (!schema || typeof schema === 'function') return undefined;
  return schema as RuntimeZodSchema;
}

function collectionShape(name: keyof typeof collections): Record<string, RuntimeZodSchema> {
  return collectionSchema(name)?.shape ?? {};
}

function collectionGlob(collection: unknown): { base: string; pattern: string } | undefined {
  const glob = (collection as { loader?: { glob?: { base?: string; pattern?: string } } } | undefined)?.loader?.glob;
  return glob?.base && glob?.pattern ? { base: glob.base, pattern: glob.pattern } : undefined;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const findCol = (header: readonly string[], candidates: readonly string[]): string | undefined =>
  candidates.find((name) => header.includes(name));

const hasAll = (header: readonly string[], required: readonly string[]): boolean =>
  required.every((col) => header.includes(col));

function displayPath(file: string, base: string, cwd: string, isSingleFile: boolean): string {
  const relCwd = relative(cwd, file);
  if (relCwd && !relCwd.startsWith('..') && !relCwd.startsWith(sep)) {
    return relCwd.split(sep).join('/');
  }
  if (isSingleFile) return basename(file);
  return relative(dirname(base), file).split(sep).join('/');
}

/** Parse CSV rows cleanly with strict quote validation and exact spreadsheet line numbers. */
function parseTable(text: string, shown: string, skipComments: boolean): ParsedCsvTable | string {
  try {
    parseRows(text);
  } catch (error) {
    const msg = error instanceof CsvError ? error.message : 'could not be read as CSV';
    const match = /^(?:line|row) (\d+):\s*(.*)$/.exec(msg);
    return match ? `${shown} row ${match[1]}: ${match[2]}.` : `${shown} row 1: ${msg}.`;
  }

  const rawRows = parseSheetCsv(text);
  if (!rawRows.length) return `${shown} row 1: the file is empty (it needs a header row).`;

  let extraLines = 0;
  const lineAt = (rowCells: readonly string[], index: number): number => {
    const line = index + 1 + extraLines;
    for (const cell of rowCells) {
      for (let i = 0; i < cell.length; i++) if (cell[i] === '\n') extraLines++;
    }
    return line;
  };

  const headerCells = rawRows[0]!;
  lineAt(headerCells, 0);
  const header = headerCells.map((h) => h.trim().toLowerCase());
  const seen = new Set<string>();
  const structureProblems: string[] = [];
  for (const name of header) {
    if (name === '') structureProblems.push(`${shown} row 1: the header row has an empty column name.`);
    else if (seen.has(name)) structureProblems.push(`${shown} row 1: the header row lists "${name}" twice.`);
    seen.add(name);
  }
  if (structureProblems.length) return { header, rows: [], structureProblems };

  const rows: ParsedCsvRow[] = [];
  for (let i = 1; i < rawRows.length; i++) {
    const cells = rawRows[i]!;
    const line = lineAt(cells, i);
    if (cells.every((c) => c.trim() === '')) continue;
    if (skipComments && (cells[0] ?? '').trim().startsWith('#')) continue;
    if (cells.length !== header.length) {
      structureProblems.push(`${shown} row ${line}: expected ${header.length} columns (${header.join(', ')}), found ${cells.length}.`);
      continue;
    }
    const values: Record<string, string> = {};
    header.forEach((name, idx) => {
      values[name] = (cells[idx] ?? '').trim();
    });
    rows.push({ line, values, cells });
  }
  return { header, rows, structureProblems };
}

/** Walk a folder recursively for `.json` and `.csv` files (skipping hidden entries and `node_modules`). */
function collectFiles(folder: string): string[] {
  const found: string[] = [];
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.name.startsWith('.') || entry.name === 'node_modules') continue;
      const full = join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile() && /\.(json|csv)$/i.test(entry.name)) found.push(full);
    }
  };
  walk(folder);
  return found.sort();
}

const FOLDER_COLLECTION: Readonly<Record<string, keyof typeof collections>> = {
  lessons: 'lessons',
  cards: 'cards',
  'fill-in': 'fill-in',
  fillin: 'fill-in',
  organizer: 'organizer',
  'label-it': 'label-it',
  labelit: 'label-it',
  questions: 'questions',
  videos: 'videos',
  visuals: 'visuals',
  pulse: 'pulse',
  pillo: 'pulse',
  triage: 'triage',
  cueword: 'cueword',
  crossword: 'cueword',
  suture: 'suture',
  'word-path': 'suture',
  wordpath: 'suture',
  'hello-cards': 'hello-cards',
  'math-course': 'mathCourse',
  'study-sets': 'studySets',
};

const FOLDER_SPECIAL: Readonly<Record<string, JsonKind>> = {
  stat: 'stat',
  'module-path': 'modulePath',
  manifests: 'modulePath',
  breaks: 'breaks',
  gloves: 'gloves',
  images: 'images',
  'anatomy-function': 'anatomyFunction',
  'anatomy-synonyms': 'anatomySynonyms',
};

type JsonKind =
  | 'objectivesBundle'
  | { kind: 'collection'; name: keyof typeof collections }
  | 'stat'
  | 'modulePath'
  | 'breaks'
  | 'gloves'
  | 'images'
  | 'anatomyFunction'
  | 'anatomySynonyms'
  | 'lessonBoard'
  | 'mathPractice'
  | 'mathCases';

function detectJsonByFolder(file: string): JsonKind | undefined {
  const parts = resolve(file).split(sep).slice(0, -1).reverse();
  for (const part of parts) {
    const key = part.toLowerCase();
    if (key === 'good' || key === 'bad' || key === 'fixtures' || key === 'content' || key === 'samples' || key === 'templates') continue;
    if (Object.hasOwn(FOLDER_COLLECTION, key)) return { kind: 'collection', name: FOLDER_COLLECTION[key]! };
    if (Object.hasOwn(FOLDER_SPECIAL, key)) return FOLDER_SPECIAL[key]!;
    if (key === 'games') return undefined;
  }
  return undefined;
}

function detectJsonByShape(data: Record<string, unknown>, file: string): JsonKind | undefined {
  const stem = basename(file, '.json').toLowerCase();
  if (data.format === 'cueory-study-set') return { kind: 'collection', name: 'studySets' };
  if ('pictures' in data || 'clauses' in data) return 'lessonBoard';
  if ('functions' in data || ('sources' in data && !Array.isArray(data.sources))) return 'anatomyFunction';
  if ('synonyms' in data && '_source' in data) return 'anatomySynonyms';
  if ('ideas' in data) return 'breaks';
  if ('messages' in data) return 'gloves';
  if ('files' in data && ('sourceUrl' in data || 'licence' in data || 'creditAdapted' in data || 'folder' in data)) return 'images';
  if ('modules' in data && ('scorecard' in data || 'worksheet' in data || 'modulePages' in data)) return { kind: 'collection', name: 'mathCourse' };
  if ('modules' in data && 'problems' in data && 'activities' in data) return 'mathPractice';
  if ('cases' in data && 'rights' in data && 'labels' in data && 'patients' in data) return 'mathCases';
  if ('sentences' in data || ('course' in data && 'order' in data)) return { kind: 'collection', name: 'lessons' };
  if ('cards' in data) return { kind: 'collection', name: 'cards' };
  if ('oddOne' in data) return { kind: 'collection', name: 'triage' };
  if ('groups' in data) return { kind: 'collection', name: 'organizer' };
  if ('image' in data && 'labels' in data) return { kind: 'collection', name: 'label-it' };
  if ('starters' in data) return { kind: 'collection', name: 'hello-cards' };
  if ('objectives' in data) return 'objectivesBundle';
  if ('questions' in data) return 'stat';
  if ('videoId' in data || 'captionsUrl' in data || 'transcriptUrl' in data) return { kind: 'collection', name: 'videos' };
  if ('depictions' in data || 'lessonIds' in data || ('sources' in data && Array.isArray(data.sources))) return { kind: 'collection', name: 'visuals' };
  if ('words' in data) return { kind: 'collection', name: 'suture' };
  if ('grid' in data && 'clues' in data) return { kind: 'collection', name: 'cueword' };
  if ('word' in data || 'cue' in data) return { kind: 'collection', name: 'pulse' };
  if ('course' in data && 'lessons' in data) return 'modulePath';
  if ('items' in data && Array.isArray(data.items)) {
    const first = data.items.find((item) => isRecord(item));
    if (first && ('sentence' in first || 'distractors' in first)) return { kind: 'collection', name: 'fill-in' };
    if (first && ('stem' in first || 'choices' in first || 'key' in first || 'rationales' in first)) {
      return { kind: 'collection', name: 'questions' };
    }
    if (/fill[-_]?in/.test(stem)) return { kind: 'collection', name: 'fill-in' };
    if (/question/.test(stem)) return { kind: 'collection', name: 'questions' };
  }
  return detectJsonByName(stem);
}

function detectJsonByName(stem: string): JsonKind | undefined {
  const tokens: Array<[RegExp, JsonKind]> = [
    [/lesson[-_]?board/, 'lessonBoard'],
    [/module[-_]?path/, 'modulePath'],
    [/math[-_]?course/, { kind: 'collection', name: 'mathCourse' }],
    [/math[-_]?practice/, 'mathPractice'],
    [/math[-_]?cases/, 'mathCases'],
    [/fill[-_]?in/, { kind: 'collection', name: 'fill-in' }],
    [/label[-_]?it/, { kind: 'collection', name: 'label-it' }],
    [/hello[-_]?cards/, { kind: 'collection', name: 'hello-cards' }],
    [/word[-_]?path|suture/, { kind: 'collection', name: 'suture' }],
    [/cueword|crossword/, { kind: 'collection', name: 'cueword' }],
    [/pulse|pillo/, { kind: 'collection', name: 'pulse' }],
    [/triage/, { kind: 'collection', name: 'triage' }],
    [/organizer/, { kind: 'collection', name: 'organizer' }],
    [/question/, { kind: 'collection', name: 'questions' }],
    [/video/, { kind: 'collection', name: 'videos' }],
    [/visual/, { kind: 'collection', name: 'visuals' }],
    [/card/, { kind: 'collection', name: 'cards' }],
    [/lesson/, { kind: 'collection', name: 'lessons' }],
    [/stat/, 'stat'],
    [/idea|break/, 'breaks'],
    [/glove/, 'gloves'],
  ];
  for (const [pattern, target] of tokens) {
    if (pattern.test(stem)) return target;
  }
  return undefined;
}

function checkImageManifest(data: Record<string, unknown>, shown: string, file: string): string[] {
  const problems: string[] = [];
  for (const key of ['id', 'source', 'sourceUrl', 'licence', 'licenceUrl', 'credit', 'creditAdapted', 'folder'] as const) {
    if (typeof data[key] !== 'string' || !String(data[key]).trim()) problems.push(`${shown}: the ${key} field is empty.`);
  }
  if (data.status !== 'draft' && data.status !== 'approved') {
    problems.push(`${shown}: the status is ${JSON.stringify(data.status)}; use "draft" or "approved".`);
  }
  if (!Array.isArray(data.files)) {
    problems.push(`${shown}: files must be a list of image records.`);
    return problems;
  }
  data.files.forEach((entry, index) => {
    if (!isRecord(entry)) {
      problems.push(`${shown}: image entry ${index + 1} must be an object.`);
      return;
    }
    for (const key of ['file', 'title', 'sourcePage', 'downloadUrl', 'downloadDate', 'sha256', 'changes'] as const) {
      if (typeof entry[key] !== 'string') problems.push(`${shown}: entry ${index + 1} is missing ${key}.`);
    }
    if (typeof entry.bytes !== 'number' || entry.bytes <= 0) problems.push(`${shown}: entry ${index + 1} needs a positive bytes size.`);
  });
  if (problems.length) return problems;

  const manifest = data as unknown as ImageManifest;
  const hosted = new Map<string, { bytes: number; sha256: string }>();
  const publicRoot = resolve(repoRoot, 'public');
  const publicDir = resolve(publicRoot, manifest.folder.replace(/^\/+/, ''));
  if (publicDir !== publicRoot && !publicDir.startsWith(publicRoot + sep)) {
    return [`${shown}: folder must stay inside public/.`];
  }
  const checkHosted = existsSync(publicDir) || resolve(file).startsWith(resolve(repoRoot, 'content') + sep);
  let names: string[] = [];
  try {
    names = readdirSync(publicDir);
  } catch {
    names = [];
  }
  for (const name of names) {
    let bytes: Buffer;
    try {
      // Read directly (no separate stat first), so there is no check-then-use gap; directories throw and are skipped.
      bytes = readFileSync(join(publicDir, name));
    } catch {
      continue;
    }
    hosted.set(name, { bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') });
  }
  if (checkHosted) {
    return manifestProblems(manifest, hosted).map((msg) => `${shown}: ${msg}`);
  }
  const hostedFromManifest = new Map(manifest.files.map((f) => [f.file, { bytes: f.bytes, sha256: f.sha256 }]));
  return manifestProblems(manifest, hostedFromManifest).map((msg) => `${shown}: ${msg}`);
}

function checkAnatomyJson(data: Record<string, unknown>, shown: string, file: string): string[] {
  const problems: string[] = [];
  if (typeof data.status !== 'string' || !data.status.trim()) problems.push(`${shown}: the status field is empty.`);
  if ('sources' in data && !('functions' in data)) {
    if (!isRecord(data.sources)) {
      problems.push(`${shown}: sources must be an object mapping URLs to references.`);
      return problems;
    }
    for (const [url, src] of Object.entries(data.sources)) {
      if (!/^https:\/\/\S+$/.test(url)) problems.push(`${shown}: source key "${url}" must start with https://.`);
      if (!isRecord(src) || typeof src.apa7 !== 'string' || !src.apa7.trim()) {
        problems.push(`${shown}: source "${url}" needs an apa7 reference.`);
      } else if (referenceRuns(src.apa7).filter((r) => r.italic).length !== 1) {
        problems.push(`${shown}: source "${url}" apa7 needs one title between asterisks.`);
      }
      if (!isRecord(src) || typeof src.checked !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(src.checked)) {
        problems.push(`${shown}: source "${url}" needs a checked date written YYYY-MM-DD.`);
      }
    }
    return problems;
  }
  if (!isRecord(data.functions)) {
    problems.push(`${shown}: functions must be an object keyed by structure id.`);
    return problems;
  }
  const isFixture = basename(file).toLowerCase() === 'fixture.json';
  for (const [id, entry] of Object.entries(data.functions)) {
    if (!isRecord(entry)) {
      problems.push(`${shown}: entry "${id}" must be an object.`);
      continue;
    }
    if (typeof entry.text !== 'string' || !entry.text.trim()) {
      problems.push(`${shown}: entry "${id}" has empty text.`);
    } else if (!isFixture && (entry.text.trim().length < 30 || entry.text.length > 280)) {
      problems.push(`${shown}: entry "${id}" text must be 30 to 280 characters.`);
    }
    if (!Array.isArray(entry.sources) || (!isFixture && entry.sources.length === 0)) {
      problems.push(`${shown}: entry "${id}" needs at least one source URL.`);
    } else {
      for (const url of entry.sources) {
        if (typeof url !== 'string' || !/^https:\/\/\S+$/.test(url)) {
          problems.push(`${shown}: entry "${id}" source "${String(url)}" must start with https://.`);
        }
      }
    }
    if (entry.cite !== undefined) {
      if (!Array.isArray(entry.cite)) {
        problems.push(`${shown}: entry "${id}" cite must be a list.`);
      } else {
        for (const cite of entry.cite) {
          if (!isRecord(cite) || typeof cite.url !== 'string' || typeof cite.where !== 'string' || typeof cite.verified !== 'string') {
            problems.push(`${shown}: entry "${id}" has an incomplete cite record.`);
            continue;
          }
          if (!cite.where.trim() || !cite.verified.trim()) {
            problems.push(`${shown}: entry "${id}" cite needs both "where" and "verified".`);
          }
          if (cite.verified === NOT_SUPPORTED && (typeof cite.note !== 'string' || !cite.note.trim())) {
            problems.push(`${shown}: entry "${id}" not-supported cite needs a note saying what is missing.`);
          }
        }
      }
    }
  }
  return problems;
}

function checkMathPracticeJson(data: Record<string, unknown>, shown: string): string[] {
  const problems: string[] = [];
  if (data.status !== 'sample') problems.push(`${shown}: the status is ${JSON.stringify(data.status)}; use "sample".`);
  if (typeof data.label !== 'string' || !data.label.includes('held for nurse review')) {
    problems.push(`${shown}: the label must say "held for nurse review".`);
  }
  if (!Array.isArray(data.modules) || !isRecord(data.activities) || !isRecord(data.problems) || !Array.isArray(data.pages)) {
    problems.push(`${shown}: needs modules, activities, problems and pages.`);
    return problems;
  }
  const s = data as unknown as PracticeSamples;
  const slugs = new Set(s.modules.map((m) => m.slug));
  if (slugs.size !== s.modules.length) problems.push(`${shown}: module slugs must be unique.`);
  for (const id of ACTIVITY_IDS) {
    if (!s.activities[id]) problems.push(`${shown}: missing activity metadata for "${id}".`);
    const p = s.problems[id];
    if (!p) { problems.push(`${shown}: missing sample problem for "${id}".`); continue; }
    if (p.activity !== id) problems.push(`${shown}: problem "${id}" has activity "${p.activity}".`);
    if (!p.scratch?.lines?.length || p.scratch.circle >= p.scratch.lines.length) {
      problems.push(`${shown}: problem "${id}" scratch needs lines and a valid circle index.`);
    }
  }
  for (const page of s.pages) {
    if (!slugs.has(page.module)) problems.push(`${shown}: page points to unknown module "${page.module}".`);
    if (!ACTIVITY_IDS.includes(page.activity)) problems.push(`${shown}: page points to unknown activity "${page.activity}".`);
  }
  return problems;
}

/**
 * The anatomy lab's related names (content/anatomy-synonyms/, generated by scripts/build-anatomy-synonyms.mjs from
 * Uberon): a review status, the source with its licence and credit, and names keyed by FMA id.
 */
function checkAnatomySynonyms(data: Record<string, unknown>, shown: string): string[] {
  const problems: string[] = [];
  const allowed = new Set(['status', '_about', '_source', 'synonyms']);
  for (const key of Object.keys(data)) if (!allowed.has(key)) problems.push(`${shown}: "${key}" isn't a field of an anatomy synonyms file.`);
  if (data.status !== 'draft' && data.status !== 'approved') problems.push(`${shown}: "status" must be "draft" or "approved".`);
  const filled = (value: unknown): value is string => typeof value === 'string' && value.trim() !== '';
  const source = data._source;
  if (!isRecord(source)) {
    problems.push(`${shown}: "_source" must say where the names come from (name, url, version, licence, licenceUrl, credit).`);
  } else {
    for (const field of ['name', 'url', 'file', 'version', 'licence', 'licenceUrl', 'credit']) {
      if (!filled(source[field])) problems.push(`${shown}: "_source.${field}" is missing or empty.`);
    }
    for (const field of ['url', 'licenceUrl']) {
      if (filled(source[field]) && !/^https:\/\/[^\s]+$/.test(source[field])) problems.push(`${shown}: "_source.${field}" must be an https address.`);
    }
  }
  const synonyms = data.synonyms;
  if (!isRecord(synonyms)) {
    problems.push(`${shown}: "synonyms" must be an object of FMA ids, each with a list of names.`);
    return problems;
  }
  for (const [id, names] of Object.entries(synonyms)) {
    if (!/^FMA\d+$/.test(id)) problems.push(`${shown}: "${id}" isn't a structure id like FMA7204.`);
    if (!Array.isArray(names) || names.length === 0) {
      problems.push(`${shown}: ${id} needs a non-empty list of names.`);
      continue;
    }
    if (names.length > 12) problems.push(`${shown}: ${id} has more than 12 names.`);
    for (const name of names) {
      if (!filled(name) || name.length > 120 || name.trim() !== name || /[\u0000-\u001f]/.test(name)) {
        problems.push(`${shown}: ${id} has a name that is empty, longer than 120 characters, padded with spaces or holds a control character.`);
      }
    }
    if (new Set(names.map((name) => String(name).toLowerCase())).size !== names.length) problems.push(`${shown}: ${id} lists the same name twice.`);
  }
  return problems;
}

async function validateJson(file: string, shown: string, knownKind?: JsonKind): Promise<{ problems: string[]; data?: unknown; collection?: keyof typeof collections }> {
  let data: unknown;
  try {
    data = JSON.parse(readFileSync(file, 'utf8'));
  } catch (error) {
    const reason = error instanceof Error ? error.message : 'unreadable';
    return { problems: [`${shown}: isn't valid JSON (${reason}). Check for a missing comma, quote or bracket.`] };
  }

  const folderKind = knownKind ?? detectJsonByFolder(file);
  const resolved = folderKind ?? (isRecord(data) ? detectJsonByShape(data, file) : detectJsonByName(basename(file, '.json').toLowerCase()));

  if (!resolved) {
    return {
      data,
      problems: [`${shown}: doesn't match any Cueory content format. Check its fields or put it inside a content folder (for example cards/ or lessons/).`],
    };
  }

  if (typeof resolved === 'object') {
    const schema = collectionSchema(resolved.name);
    if (!schema) return { data, collection: resolved.name, problems: [] };
    const result = await schema.safeParseAsync(data);
    return {
      data,
      collection: resolved.name,
      problems: result.success ? [] : fileProblems(shown, result.error?.issues ?? [], data),
    };
  }

  if (resolved === 'objectivesBundle') {
    if (!isRecord(data)) return { data, problems: [`${shown}: objectives bundle must be an object.`] };
    const { status, module, objectives } = data;
    const problems = objectivesProblems({ status, module, objectives });
    const allowed = new Set(['status', 'module', 'objectives', 'scriptSections', 'studyItems', 'caseSteps', 'questions']);
    const extra = Object.keys(data).filter((key) => !allowed.has(key));
    if (extra.length) problems.push(`unexpected fields: ${extra.join(', ')}`);
    const hasArtifacts = ['scriptSections', 'studyItems', 'caseSteps', 'questions'].some((key) => key in data);
    if (hasArtifacts) {
      const coverage = checkObjectivesCoverage(data as Parameters<typeof checkObjectivesCoverage>[0]);
      problems.push(...coverage.problems);
    }
    return { data, problems: [...new Set(problems)].map((message) => `${shown}: ${message}`) };
  }
  if (resolved === 'stat') {
    const result = await statSampleSchema.safeParseAsync(data);
    return { data, problems: result.success ? [] : fileProblems(shown, result.error.issues as Issue[], data) };
  }
  if (resolved === 'modulePath') {
    const result = await modulePathSchema.safeParseAsync(data);
    return { data, problems: result.success ? [] : fileProblems(shown, result.error.issues as Issue[], data) };
  }
  if (resolved === 'breaks') {
    if (!isRecord(data) || data.sample !== true || Object.keys(data).some((k) => k !== 'ideas' && k !== 'sample')) {
      return { data, problems: [`${shown}: breaks file needs sample: true and an ideas list with no extra fields.`] };
    }
    try { parseIdeas({ ideas: data.ideas }); return { data, problems: [] }; }
    catch (error) { return { data, problems: [`${shown}: ${error instanceof Error ? error.message : 'invalid break ideas'}`] }; }
  }
  if (resolved === 'gloves') {
    try { parseGloveMessages(data); return { data, problems: [] }; }
    catch (error) { return { data, problems: [`${shown}: ${error instanceof Error ? error.message : 'invalid glove messages'}`] }; }
  }
  if (resolved === 'lessonBoard') {
    return { data, problems: boardProblems(data).map((msg) => `${shown}: ${msg}`) };
  }
  if (resolved === 'images') {
    if (!isRecord(data)) return { data, problems: [`${shown}: image manifest must be a JSON object.`] };
    return { data, problems: checkImageManifest(data, shown, file) };
  }
  if (resolved === 'anatomyFunction') {
    if (!isRecord(data)) return { data, problems: [`${shown}: anatomy file must be a JSON object.`] };
    return { data, problems: checkAnatomyJson(data, shown, file) };
  }
  if (resolved === 'anatomySynonyms') {
    if (!isRecord(data)) return { data, problems: [`${shown}: anatomy synonyms file must be a JSON object.`] };
    return { data, problems: checkAnatomySynonyms(data, shown) };
  }
  if (resolved === 'mathPractice') {
    if (!isRecord(data)) return { data, problems: [`${shown}: math practice file must be a JSON object.`] };
    return { data, problems: checkMathPracticeJson(data, shown) };
  }
  if (resolved === 'mathCases') {
    // Math case studies (content/samples/math-cases.json): made-up sample orders, held for nurse review. The page
    // builder runs the same check, so a file that passes here builds.
    try { validateMathCases(data); return { data, problems: [] }; }
    catch (error) { return { data, problems: [`${shown}: ${error instanceof Error ? error.message : 'invalid math case studies'}`] }; }
  }
  return { data, problems: [] };
}

/** Validate scalar per-row metadata columns (e.g. `status`, `lesson`, `title`) against a Zod field schema. */
async function validatePerRowColumn(
  shown: string,
  colName: string,
  schema: { safeParseAsync: (val: unknown) => Promise<{ success: boolean; error?: { issues: unknown[] } }> },
  rows: readonly ParsedCsvRow[],
  transform: (raw: string) => unknown = (raw) => raw,
): Promise<string[]> {
  const problems: string[] = [];
  for (const row of rows) {
    const val = transform(row.values[colName] ?? '');
    const res = await schema.safeParseAsync(val);
    if (!res.success && res.error) {
      problems.push(...csvProblems(shown, res.error.issues as Issue[], {
        rowLines: [row.line],
        columnNames: { [colName]: colName },
        data: { [colName]: val },
      }));
    }
  }
  return problems;
}

async function validateScalarColumns(
  shown: string,
  shape: Record<string, RuntimeZodSchema>,
  rows: readonly ParsedCsvRow[],
  columns: ReadonlyArray<readonly [string, string | undefined, ((raw: string) => unknown)?]>,
): Promise<string[]> {
  const problems: string[] = [];
  for (const [schemaKey, colName, transform] of columns) {
    if (colName && shape[schemaKey]) {
      problems.push(...await validatePerRowColumn(shown, colName, shape[schemaKey]!, rows, transform));
    }
  }
  return problems;
}

async function validateCardsCsv(shown: string, table: ParsedCsvTable, file: string): Promise<string[]> {
  const { header, rows } = table;
  const frontCol = findCol(header, ['front', 'question']);
  const backCol = findCol(header, ['back', 'answer']);
  const problems: string[] = [];
  if (!frontCol) problems.push(`${shown} row 1: add a "front" (or "question") column to the header row.`);
  if (!backCol) problems.push(`${shown} row 1: add a "back" (or "answer") column to the header row.`);
  if (!rows.length) problems.push(`${shown} row 1: the spreadsheet has no card rows under the header row.`);
  if (problems.length) return problems;

  const idCol = findCol(header, ['id', 'card_id']);
  const blankCol = findCol(header, ['blank']);
  const lessonCol = findCol(header, ['lesson']);
  const titleCol = findCol(header, ['title']);
  const statusCol = findCol(header, ['status']);

  const columnNames: Record<string, string> = { front: frontCol!, back: backCol! };
  if (idCol) columnNames.id = idCol;
  if (blankCol) columnNames.blank = blankCol;
  if (lessonCol) columnNames.lesson = lessonCol;
  if (titleCol) columnNames.title = titleCol;
  if (statusCol) columnNames.status = statusCol;

  const rowProblems = await validateScalarColumns(shown, collectionShape('cards'), rows, [
    ['lesson', lessonCol],
    ['title', titleCol],
    ['status', statusCol],
  ]);

  const groups = new Map<string, ParsedCsvRow[]>();
  for (const row of rows) {
    const key = lessonCol ? (row.values[lessonCol] || '__blank__') : '__deck__';
    const list = groups.get(key) ?? [];
    list.push(row);
    groups.set(key, list);
  }

  for (const [, groupRows] of groups) {
    const first = groupRows[0]!;
    const deck = {
      lesson: lessonCol ? (first.values[lessonCol] || 'sample-lesson') : 'sample-lesson',
      title: titleCol ? (first.values[titleCol] || 'Deck') : basename(file, '.csv'),
      status: statusCol ? (first.values[statusCol] || 'sample') : 'sample',
      cards: groupRows.map((row, idx) => ({
        id: idCol ? (row.values[idCol] ?? '') : `card-${idx + 1}`,
        front: row.values[frontCol!] ?? '',
        back: row.values[backCol!] ?? '',
        ...(blankCol && (row.values[blankCol] ?? '') !== '' ? { blank: row.values[blankCol] } : {}),
      })),
    };
    const res = await collectionSchema('cards')!.safeParseAsync(deck);
    if (!res.success && res.error) {
      const issues = res.error.issues.filter(
        (issue) => !['lesson', 'title', 'status'].includes(String(issue.path[0])),
      );
      rowProblems.push(...csvProblems(shown, issues, {
        arrayKey: 'cards',
        rowLines: groupRows.map((r) => r.line),
        columnNames,
        data: deck,
      }));
    }
  }
  return [...new Set(rowProblems)];
}

async function validateFillInCsv(shown: string, table: ParsedCsvTable): Promise<string[]> {
  const { header, rows } = table;
  if (!header.includes('sentence')) return [`${shown} row 1: add a "sentence" column to the header row.`];
  if (!rows.length) return [`${shown} row 1: the spreadsheet has no rows under the header row.`];

  const idCol = findCol(header, ['id', 'item_id']);
  const distractorsCol = findCol(header, ['distractors']);
  const lessonCol = findCol(header, ['lesson']);
  const statusCol = findCol(header, ['status']);
  const columnNames: Record<string, string> = { sentence: 'sentence' };
  if (idCol) columnNames.id = idCol;
  if (distractorsCol) columnNames.distractors = distractorsCol;
  if (lessonCol) columnNames.lesson = lessonCol;
  if (statusCol) columnNames.status = statusCol;

  const problems = await validateScalarColumns(shown, collectionShape('fill-in'), rows, [
    ['lesson', lessonCol],
    ['status', statusCol],
  ]);

  const payload = {
    lesson: lessonCol && rows[0]!.values[lessonCol] ? rows[0]!.values[lessonCol] : 'sample-lesson',
    status: 'sample',
    items: rows.map((row, idx) => {
      const rawDist = distractorsCol ? (row.values[distractorsCol] ?? '') : '';
      return {
        id: idCol ? (row.values[idCol] ?? '') : `item-${idx + 1}`,
        sentence: row.values.sentence ?? '',
        ...(distractorsCol && rawDist !== '' ? { distractors: rawDist.split(';').map((s) => s.trim()) } : {}),
      };
    }),
  };
  const res = await collectionSchema('fill-in')!.safeParseAsync(payload);
  if (!res.success && res.error) {
    const issues = res.error.issues.filter(
      (issue) => !['lesson', 'status'].includes(String(issue.path[0])),
    );
    problems.push(...csvProblems(shown, issues, {
      arrayKey: 'items',
      rowLines: rows.map((r) => r.line),
      columnNames,
      data: payload,
    }));
  }
  return [...new Set(problems)];
}

async function validateOrganizerCsv(shown: string, table: ParsedCsvTable, file: string): Promise<string[]> {
  const { header, rows } = table;
  const groupCol = findCol(header, ['group', 'group_id']);
  const textCol = findCol(header, ['text', 'item']);
  const groupNameCol = findCol(header, ['group_name']);
  const idCol = findCol(header, ['id', 'item_id']);
  const lessonCol = findCol(header, ['lesson']);
  const titleCol = findCol(header, ['title']);
  const statusCol = findCol(header, ['status']);
  const problems: string[] = [];
  if (!groupCol) problems.push(`${shown} row 1: add a "group" column to the header row.`);
  if (!textCol) problems.push(`${shown} row 1: add a "text" (or "item") column to the header row.`);
  if (!rows.length) problems.push(`${shown} row 1: the spreadsheet has no rows under the header row.`);
  if (problems.length) return problems;

  problems.push(...await validateScalarColumns(shown, collectionShape('organizer'), rows, [
    ['lesson', lessonCol],
    ['title', titleCol],
    ['status', statusCol],
  ]));

  const groupMap = new Map<string, { id: string; name: string }>();
  for (const row of rows) {
    const gid = row.values[groupCol!] ?? '';
    const gname = groupNameCol ? (row.values[groupNameCol] || gid) : gid;
    if (gid && !groupMap.has(gid)) groupMap.set(gid, { id: gid, name: gname || gid });
  }
  const payload = {
    lesson: lessonCol && rows[0]!.values[lessonCol] ? rows[0]!.values[lessonCol] : 'sample-lesson',
    status: 'sample',
    title: titleCol && rows[0]!.values[titleCol] ? rows[0]!.values[titleCol] : basename(file, '.csv'),
    groups: [...groupMap.values()],
    items: rows.map((row, idx) => ({
      id: idCol ? (row.values[idCol] ?? '') : `item-${idx + 1}`,
      text: row.values[textCol!] ?? '',
      group: row.values[groupCol!] ?? '',
    })),
  };
  const res = await collectionSchema('organizer')!.safeParseAsync(payload);
  if (!res.success && res.error) {
    const issues = res.error.issues.filter(
      (issue) => !['lesson', 'title', 'status'].includes(String(issue.path[0])),
    );
    const columnNames: Record<string, string> = { group: groupCol!, text: textCol! };
    if (idCol) columnNames.id = idCol;
    problems.push(...csvProblems(shown, issues, {
      arrayKey: 'items',
      rowLines: rows.map((r) => r.line),
      columnNames,
      data: payload,
    }));
  }
  return [...new Set(problems)];
}

async function validateLessonsCsv(shown: string, table: ParsedCsvTable, file: string): Promise<string[]> {
  const { header, rows } = table;
  const textCol = findCol(header, ['text', 'sentence', 'sentences']);
  if (!textCol) return [`${shown} row 1: add a "text" (or "sentence") column to the header row.`];
  if (!rows.length) return [`${shown} row 1: the spreadsheet has no rows under the header row.`];

  const idCol = findCol(header, ['sentence_id', 'id']);
  const lessonCol = findCol(header, ['lesson']);
  const courseCol = findCol(header, ['course']);
  const orderCol = findCol(header, ['order']);
  const titleCol = findCol(header, ['title']);
  const summaryCol = findCol(header, ['summary']);
  const statusCol = findCol(header, ['status']);
  const columnNames: Record<string, string> = { text: textCol };
  if (idCol) columnNames.id = idCol;
  if (courseCol) columnNames.course = courseCol;
  if (orderCol) columnNames.order = orderCol;
  if (titleCol) columnNames.title = titleCol;
  if (summaryCol) columnNames.summary = summaryCol;
  if (statusCol) columnNames.status = statusCol;

  const problems = await validateScalarColumns(shown, collectionShape('lessons'), rows, [
    ['course', courseCol],
    ['order', orderCol, (raw) => (/^-?\d+(\.\d+)?$/.test(raw) ? Number(raw) : raw)],
    ['title', titleCol],
    ['summary', summaryCol],
    ['status', statusCol],
  ]);

  const groups = new Map<string, ParsedCsvRow[]>();
  for (const row of rows) {
    const key = lessonCol ? (row.values[lessonCol] || '__lesson__') : '__lesson__';
    const list = groups.get(key) ?? [];
    list.push(row);
    groups.set(key, list);
  }
  for (const [, groupRows] of groups) {
    const first = groupRows[0]!;
    const rawOrder = orderCol ? (first.values[orderCol] ?? '') : '1';
    const lessonObj = {
      course: courseCol && first.values[courseCol] ? first.values[courseCol] : 'sample-course',
      order: /^\d+$/.test(rawOrder) ? Number(rawOrder) : 1,
      title: titleCol && first.values[titleCol] ? first.values[titleCol] : basename(file, '.csv'),
      summary: summaryCol ? (first.values[summaryCol] ?? '') : '',
      status: statusCol && first.values[statusCol] ? first.values[statusCol] : 'sample',
      sentences: groupRows.map((row, idx) => ({
        id: idCol ? (row.values[idCol] ?? '') : `s${idx + 1}`,
        text: row.values[textCol] ?? '',
      })),
    };
    const res = await collectionSchema('lessons')!.safeParseAsync(lessonObj);
    if (!res.success && res.error) {
      const issues = res.error.issues.filter(
        (issue) => !['course', 'order', 'title', 'summary', 'status'].includes(String(issue.path[0])),
      );
      problems.push(...csvProblems(shown, issues, {
        arrayKey: 'sentences',
        rowLines: groupRows.map((r) => r.line),
        columnNames,
        data: lessonObj,
      }));
    }
  }
  return [...new Set(problems)];
}

async function validateQuestionsCsv(shown: string, table: ParsedCsvTable): Promise<string[]> {
  const { header, rows } = table;
  const keyCol = findCol(header, ['key', 'answer']);
  const problems: string[] = [];
  if (!hasAll(header, ['stem', 'choice_a', 'choice_b'])) {
    problems.push(`${shown} row 1: add stem, choice_a and choice_b columns to the header row.`);
  }
  if (!keyCol) problems.push(`${shown} row 1: add a "key" (or "answer") column to the header row.`);
  if (!rows.length) problems.push(`${shown} row 1: the spreadsheet has no question rows under the header row.`);
  if (problems.length) return problems;

  const idCol = findCol(header, ['id', 'item_id']);
  const typeCol = findCol(header, ['type']);
  const statusCol = findCol(header, ['status']);
  const lessonCol = findCol(header, ['lesson']);
  const LETTERS = ['a', 'b', 'c', 'd', 'e'] as const;

  const items = rows.map((row, idx) => {
    const choices: Array<{ id: string; text: string }> = [];
    for (const letter of LETTERS) {
      const col = `choice_${letter}`;
      if (!header.includes(col)) continue;
      const text = row.values[col] ?? '';
      if (letter === 'a' || letter === 'b' || text !== '') choices.push({ id: letter, text });
    }
    const rawKey = (row.values[keyCol!] ?? '')
      .split(/[;,]/)
      .map((k) => k.trim().toLowerCase())
      .filter(Boolean);
    const rationales: Record<string, string> = {};
    for (const letter of LETTERS) {
      const rCol = `rationale_${letter}`;
      const text = row.values[rCol] ?? '';
      if (text !== '') rationales[letter] = text;
    }
    return {
      id: idCol ? (row.values[idCol] ?? '') : `q-${idx + 1}`,
      status: statusCol ? (row.values[statusCol] ?? '') : 'sample',
      type: typeCol ? (row.values[typeCol] || 'single').toLowerCase() : 'single',
      stem: row.values.stem ?? '',
      choices,
      key: rawKey,
      rationales,
    };
  });

  const columnNames: Record<string, string> = { stem: 'stem', key: keyCol! };
  if (idCol) columnNames.id = idCol;
  if (typeCol) columnNames.type = typeCol;
  if (statusCol) columnNames.status = statusCol;
  for (const letter of LETTERS) {
    columnNames[`choice_${letter}`] = `choice_${letter}`;
    columnNames[`rationale_${letter}`] = `rationale_${letter}`;
  }

  const rowLines = rows.map((r) => r.line);
  const payload = {
    lesson: lessonCol && rows[0]!.values[lessonCol] ? rows[0]!.values[lessonCol] : 'sample-lesson',
    status: 'sample',
    items,
  };
  const res = await collectionSchema('questions')!.safeParseAsync(payload);
  if (!res.success && res.error) {
    for (const issue of res.error.issues) {
      if (issue.path.length === 1 && issue.path[0] === 'items') {
        const match = /\b(?:item|question)\s+"?([a-z0-9-]+)"?/i.exec(issue.message);
        const qNumMatch = /^question\s+(\d+)\b/i.exec(issue.message);
        let rowLine: number | undefined;
        if (match) {
          const foundIdx = items.findIndex((item) => item.id === match[1]);
          if (foundIdx >= 0) rowLine = rowLines[foundIdx];
        } else if (qNumMatch) {
          rowLine = rowLines[Number(qNumMatch[1]) - 1];
        }
        problems.push(rowLine ? `${shown} row ${rowLine}: ${issue.message}` : `${shown}: ${issue.message}`);
      } else {
        problems.push(...csvProblems(shown, [issue], { arrayKey: 'items', rowLines, columnNames, data: payload }));
      }
    }
  }
  return [...new Set(problems)];
}

async function validateVideosCsv(shown: string, table: ParsedCsvTable): Promise<string[]> {
  const { header, rows } = table;
  const videoIdCol = findCol(header, ['videoid', 'video_id']);
  if (!videoIdCol) return [`${shown} row 1: add a "videoId" column to the header row.`];
  if (!rows.length) return [`${shown} row 1: the spreadsheet has no rows under the header row.`];

  const captionsCol = findCol(header, ['captionsurl', 'captions_url']);
  const transcriptCol = findCol(header, ['transcripturl', 'transcript_url']);
  const columnNames: Record<string, string> = {
    lesson: 'lesson',
    title: 'title',
    status: 'status',
    videoId: videoIdCol,
    captionsUrl: captionsCol ?? 'captionsUrl',
    transcriptUrl: transcriptCol ?? 'transcriptUrl',
    thumbnail: 'thumbnail',
  };
  const problems: string[] = [];
  for (const row of rows) {
    const entry: Record<string, unknown> = {
      lesson: row.values.lesson ?? '',
      title: row.values.title ?? '',
      status: row.values.status ?? '',
      videoId: row.values[videoIdCol] ?? '',
      captionsUrl: captionsCol ? (row.values[captionsCol] ?? '') : '',
      transcriptUrl: transcriptCol ? (row.values[transcriptCol] ?? '') : '',
    };
    if (header.includes('thumbnail') && (row.values.thumbnail ?? '') !== '') entry.thumbnail = row.values.thumbnail;
    const res = await collectionSchema('videos')!.safeParseAsync(entry);
    if (!res.success && res.error) {
      problems.push(...csvProblems(shown, res.error.issues, {
        rowLines: [row.line],
        columnNames,
        data: entry,
      }));
    }
  }
  return [...new Set(problems)];
}

function validateStandaloneBatchCsv(
  shown: string,
  text: string,
  kind: 'items' | 'key' | 'facts' | 'sources' | 'reviewer',
): string[] {
  const requiredMap = {
    items: ITEM_COLUMNS,
    key: KEY_COLUMNS,
    facts: FACT_COLUMNS,
    sources: SOURCE_COLUMNS,
    reviewer: REVIEWER_COLUMNS,
  } as const;
  let rows: CsvRow[];
  try {
    rows = parseStrictCsv(text, requiredMap[kind]);
  } catch (error) {
    const msg = error instanceof CsvError ? error.message : 'could not be read as CSV';
    const match = /^(?:line|row) (\d+):\s*(.*)$/.exec(msg);
    return [match ? `${shown} row ${match[1]}: ${match[2]}.` : `${shown} row 1: ${msg}.`];
  }
  const problems: string[] = [];
  if (!rows.length) problems.push(`${shown} row 1: the file has no rows under the header row.`);
  if (kind === 'sources') {
    rows.forEach((row, idx) => {
      const line = idx + 2;
      if (!(row.source_id ?? '').trim()) problems.push(`${shown} row ${line}: the source_id column is empty.`);
      const linkErr = linkProblem(row.url ?? '');
      if (linkErr) problems.push(`${shown} row ${line}: ${linkErr}.`);
    });
  } else if (kind === 'facts') {
    rows.forEach((row, idx) => {
      const line = idx + 2;
      if (!(row.fact_id ?? '').trim()) problems.push(`${shown} row ${line}: the fact_id column is empty.`);
      if (!(row.source_id ?? '').trim()) problems.push(`${shown} row ${line}: the source_id column is empty.`);
    });
  } else if (kind === 'key') {
    rows.forEach((row, idx) => {
      const line = idx + 2;
      if (!(row.item_id ?? '').trim()) problems.push(`${shown} row ${line}: the item_id column is empty.`);
      if (!(row.answer ?? '').trim()) problems.push(`${shown} row ${line}: the answer column is empty.`);
    });
  } else if (kind === 'reviewer') {
    rows.forEach((row, idx) => {
      const line = idx + 2;
      if (!(row.item_id ?? '').trim()) problems.push(`${shown} row ${line}: the item_id column is empty.`);
      if (!['pass', 'fail', 'pending'].includes((row.verdict ?? '').toLowerCase())) {
        problems.push(`${shown} row ${line}: verdict "${row.verdict ?? ''}" must be pass, fail or pending.`);
      }
    });
  } else if (kind === 'items') {
    rows.forEach((row, idx) => {
      const line = idx + 2;
      if (!(row.item_id ?? '').trim()) problems.push(`${shown} row ${line}: the item_id column is empty.`);
      if (!(row.concept_id ?? '').trim()) problems.push(`${shown} row ${line}: the concept_id column is empty.`);
      if (!(row.stem ?? '').trim()) problems.push(`${shown} row ${line}: the stem column is empty.`);
      if (!(row.rationale ?? '').trim()) problems.push(`${shown} row ${line}: the rationale column is empty.`);
      for (const l of ['a', 'b', 'c', 'd'] as const) {
        if (!(row[`choice_${l}`] ?? '').trim()) problems.push(`${shown} row ${line}: choice ${l.toUpperCase()} is empty.`);
        if (`rationale_${l}` in row && !(row[`rationale_${l}`] ?? '').trim()) {
          problems.push(`${shown} row ${line}: rationale_${l} is empty.`);
        }
      }
      if ((row.thinking_level ?? '') && !(THINKING_LEVELS as readonly string[]).includes(row.thinking_level!)) {
        problems.push(`${shown} row ${line}: thinking_level "${row.thinking_level}" must be one of ${THINKING_LEVELS.join(', ')}.`);
      }
      if ((row.technique ?? '') && !(TECHNIQUES as readonly string[]).includes(row.technique!)) {
        problems.push(`${shown} row ${line}: technique "${row.technique}" must be one of ${TECHNIQUES.join(', ')}.`);
      }
    });
  }
  return problems;
}

async function validatePuzzleCsv(
  file: string,
  shown: string,
  text: string,
  gameOverride?: 'pillo' | 'crossword' | 'word path',
): Promise<string[]> {
  const sheet = readSheet(text);
  const built = buildFromSheet(sheet, {
    game: gameOverride,
    sample: true,
    baseName: basename(file, '.csv'),
  });
  const formatRowMsg = (msg: string) => {
    const match = /^row (\d+):\s*(.*)$/.exec(msg);
    return match ? `${shown} row ${match[1]}: ${match[2]}` : `${shown}: ${msg}`;
  };
  const problems = built.problems.map(formatRowMsg);
  if (!built.game) return problems;

  const COLLECTION = { pillo: 'pulse', crossword: 'cueword', 'word path': 'suture' } as const;
  const schema = collectionSchema(COLLECTION[built.game])!;
  for (let i = 0; i < built.puzzles.length; i++) {
    const puzzle = built.puzzles[i]!;
    const rowLine = built.game === 'pillo' ? sheet.rows[i]?.line : undefined;
    const prefix = rowLine ? `${shown} row ${rowLine}` : `${shown} (${puzzle.name})`;
    const result = await schema.safeParseAsync({ ...puzzle.data, status: 'sample' });
    const schemaMessages = result.success
      ? []
      : csvProblems('', result.error?.issues ?? [], {
        rowLines: [rowLine ?? 1],
        columnNames: { word: 'word', cue: 'cue', clue: 'clue', grid: 'grid', words: 'words', extras: 'extras' },
        data: puzzle.data,
      }).map((msg) => msg.replace(/^(\s*row \d+: |:\s*)/, ''));
    const extraFindings = puzzleFindings(built.game, puzzle.data, puzzle.name.replace(/\.json$/, ''), schemaMessages);
    for (const finding of extraFindings) {
      if (finding.severity === 'problem') problems.push(`${prefix}: ${finding.message}`);
    }
  }
  return [...new Set(problems)];
}

/** A practice quiz sheet: every row needs a question, at least two options, and "correct" option numbers that exist. */
function validatePracticeQuizCsv(shown: string, table: ParsedCsvTable): string[] {
  const optionCols = table.header.filter((name) => /^option \d+$/.test(name));
  const problems: string[] = [];
  if (optionCols.length < 2) problems.push(`${shown} row 1: add at least two option columns ("option 1", "option 2").`);
  if (!table.rows.length) problems.push(`${shown} row 1: the spreadsheet has no question rows under the header row.`);
  if (problems.length) return problems;
  for (const row of table.rows) {
    const filled = optionCols.filter((name) => (row.values[name] ?? '').trim() !== '').map((name) => Number(name.slice(7)));
    if (!(row.values.question ?? '').trim()) problems.push(`${shown} row ${row.line}: the question column is empty.`);
    if (filled.length < 2) problems.push(`${shown} row ${row.line}: needs at least two filled option columns.`);
    const wanted = (row.values.correct ?? '').split(/[;,|\s]+/).filter(Boolean);
    if (!wanted.length) problems.push(`${shown} row ${row.line}: the correct column needs at least one option number such as 1 or 1;3.`);
    else if (wanted.some((token) => !filled.includes(Number(token)))) problems.push(`${shown} row ${row.line}: the correct column names an option number that is empty or missing.`);
  }
  return problems;
}

async function validateCsv(file: string, shown: string): Promise<string[]> {
  const text = readFileSync(file, 'utf8');
  const firstCheck = parseTable(text, shown, true);
  if (typeof firstCheck === 'string') return [firstCheck];

  const { header } = firstCheck;
  const stem = basename(file, '.csv').toLowerCase();

  // 1. Curriculum CSVs and lesson map
  if (hasAll(header, BLOCK_COLUMNS) || (header.includes('block_id') && header.includes('module_title'))) {
    const siblingObj = join(dirname(file), 'objectives-pilot-v4.csv');
    const objCsv = existsSync(siblingObj) ? readFileSync(siblingObj, 'utf8') : OBJECTIVE_COLUMNS.join(',') + '\n';
    const parsed = parseCurriculumV4(text, objCsv);
    return parsed.problems
      .filter((p) => p.file === 'blocks')
      .map((p) => `${shown} row ${p.row}: ${p.message}`);
  }
  if (hasAll(header, OBJECTIVE_COLUMNS) || (header.includes('objective_id') && header.includes('required_before'))) {
    const siblingBlocks = join(dirname(file), 'blocks-v4.csv');
    if (existsSync(siblingBlocks)) {
      const parsed = parseCurriculumV4(readFileSync(siblingBlocks, 'utf8'), text);
      return parsed.problems
        .filter((p) => p.file === 'objectives')
        .map((p) => `${shown} row ${p.row}: ${p.message}`);
    }
    const strict = parseTable(text, shown, false);
    if (typeof strict === 'string') return [strict];
    if (strict.structureProblems.length) return strict.structureProblems;
    const problems: string[] = [];
    const missingCols = OBJECTIVE_COLUMNS.filter((c) => !strict.header.includes(c));
    if (missingCols.length) return [`${shown} row 1: missing columns ${missingCols.join(', ')}.`];
    const seen = new Set<string>();
    for (const row of strict.rows) {
      if (!row.values.objective_id) problems.push(`${shown} row ${row.line}: the objective_id column is empty.`);
      else if (seen.has(row.values.objective_id)) problems.push(`${shown} row ${row.line}: duplicate objective_id ${row.values.objective_id}.`);
      else seen.add(row.values.objective_id);
      if (!row.values.objective) problems.push(`${shown} row ${row.line}: objective ${row.values.objective_id || ''} has no text.`.trim());
      if (!row.values.block_id) problems.push(`${shown} row ${row.line}: the block_id column is empty.`);
    }
    return problems;
  }
  if (header.includes('lesson_id') && (header.includes('unit_code') || header.includes('unit') || /lesson[-_]?map/.test(stem))) {
    const { problems } = parseLessonMap(text);
    return problems.map((p) => `${shown} row ${p.row}: ${p.message}`);
  }

  // 2. Puzzle CSV templates
  const detectedGame = sheetGame(header);
  if (detectedGame) {
    return validatePuzzleCsv(file, shown, text, detectedGame);
  }
  if (stem.includes('pillo') || (header.includes('date') && header.includes('word'))) {
    return validatePuzzleCsv(file, shown, text, 'pillo');
  }
  if (stem.includes('crossword') || (header.includes('direction') && header.includes('clue'))) {
    return validatePuzzleCsv(file, shown, text, 'crossword');
  }
  if (stem.includes('word-path') || stem.includes('wordpath') || header.includes('cells')) {
    return validatePuzzleCsv(file, shown, text, 'word path');
  }

  // 2b. Practice quiz sheets (question, option 1..n, correct, explanation): the format the practice quiz builder imports
  if (header.includes('question') && header.includes('option 1') && header.includes('correct')) {
    return validatePracticeQuizCsv(shown, firstCheck);
  }

  // 3. Batch CSV files
  if (header.includes('stem') && header.includes('choice_a') && (header.includes('fact_ids') || header.includes('source_ids') || header.includes('concept_id'))) {
    return validateStandaloneBatchCsv(shown, text, 'items');
  }
  if (header.includes('item_id') && header.includes('verdict')) {
    return validateStandaloneBatchCsv(shown, text, 'reviewer');
  }
  if (header.includes('item_id') && header.includes('answer') && header.length <= 4) {
    return validateStandaloneBatchCsv(shown, text, 'key');
  }
  if (header.includes('fact_id') && header.includes('source_id')) {
    return validateStandaloneBatchCsv(shown, text, 'facts');
  }
  if (header.includes('source_id') && header.includes('url')) {
    return validateStandaloneBatchCsv(shown, text, 'sources');
  }

  if (firstCheck.structureProblems.length) return firstCheck.structureProblems;

  // 4. Content collection CSV formats (mapped through src/content.config.ts Zod schemas)
  if ((header.includes('front') || header.includes('back') || header.includes('question') || header.includes('answer') || stem.includes('card'))
    && !header.includes('stem') && !header.includes('choice_a') && !header.includes('sentence') && !header.includes('group')) {
    return validateCardsCsv(shown, firstCheck, file);
  }
  if ((header.includes('sentence') || /fill[-_]?in/.test(stem)) && !header.includes('course') && !header.includes('stem')) {
    return validateFillInCsv(shown, firstCheck);
  }
  if (header.includes('stem') || header.includes('choice_a') || stem.includes('question')) {
    return validateQuestionsCsv(shown, firstCheck);
  }
  if ((header.includes('group') || header.includes('group_id') || stem.includes('organizer'))
    && (header.includes('text') || header.includes('item') || stem.includes('organizer'))) {
    return validateOrganizerCsv(shown, firstCheck, file);
  }
  if (header.includes('videoid') || header.includes('video_id') || stem.includes('video')) {
    return validateVideosCsv(shown, firstCheck);
  }
  if (header.includes('sentence_id') || header.includes('course') || stem.includes('lesson')) {
    return validateLessonsCsv(shown, firstCheck, file);
  }

  return [`${shown} row 1: unrecognized CSV columns (${header.join(', ')}). Use columns for cards, fill-in, organizer, questions, lessons, videos, puzzles, curriculum, or review batches.`];
}

function validateBatchFolder(dir: string, base: string, cwd: string): ValidationResult {
  const show = (f: string) => displayPath(f, base, cwd, false);
  const readBatchCsv = (rel: string, required: readonly string[], problems: string[]): CsvRow[] | undefined => {
    const path = join(dir, rel);
    if (!existsSync(path)) {
      problems.push(`${show(path)}: missing from the batch folder.`);
      return undefined;
    }
    try {
      return parseStrictCsv(readFileSync(path, 'utf8'), required);
    } catch (error) {
      const msg = error instanceof CsvError ? error.message : 'could not be read';
      const match = /^(?:line|row) (\d+):\s*(.*)$/.exec(msg);
      problems.push(match ? `${show(path)} row ${match[1]}: ${match[2]}.` : `${show(path)}: ${msg}.`);
      return undefined;
    }
  };

  const problems: string[] = [];
  const items = readBatchCsv('items.csv', ITEM_COLUMNS, problems);
  const key = readBatchCsv('key.csv', KEY_COLUMNS, problems);
  const facts = readBatchCsv('facts.csv', FACT_COLUMNS, problems);
  const sources = readBatchCsv('sources.csv', SOURCE_COLUMNS, problems);
  const reviewerDir = join(dir, 'reviewers');
  const reviewerFiles = existsSync(reviewerDir) ? readdirSync(reviewerDir).filter((f) => f.endsWith('.csv')).sort() : [];
  const reviewers: Record<string, CsvRow[]> = {};
  let checked = [items, key, facts, sources].filter(Boolean).length;
  for (const rf of reviewerFiles) {
    checked++;
    const parsed = readBatchCsv(join('reviewers', rf), REVIEWER_COLUMNS, problems);
    if (parsed) reviewers[rf.replace(/\.csv$/i, '')] = parsed;
  }
  if (problems.length || !items || !key || !facts || !sources) {
    return { checked, problems, reportLines: [] };
  }

  const input: BatchInput = { items, key, facts, sources, reviewers };
  const result = checkBatch(input);
  for (const err of result.batchErrors) problems.push(`${displayPath(dir, base, cwd, false)}: ${err}`);
  const rowById = new Map(items.map((row, idx) => [row.item_id ?? '', idx + 2]));
  for (const fail of [...result.failed, ...result.pending]) {
    const rowNum = rowById.get(fail.item_id);
    const itemsShown = show(join(dir, 'items.csv'));
    const prefix = rowNum ? `${itemsShown} row ${rowNum}` : itemsShown;
    for (const reason of fail.reasons) {
      if (reason === 'the batch has errors (see report)') continue;
      problems.push(`${prefix} (${fail.item_id}): ${reason}`);
    }
    for (const wait of fail.waiting) problems.push(`${prefix} (${fail.item_id}): ${wait}`);
  }
  return { checked, problems, reportLines: [] };
}

function looksLikeBatchFolder(dir: string): boolean {
  return existsSync(join(dir, 'items.csv')) && (
    existsSync(join(dir, 'key.csv')) || existsSync(join(dir, 'facts.csv')) || existsSync(join(dir, 'sources.csv')) || existsSync(join(dir, 'reviewers'))
  );
}

async function validateContentFile(file: string, shown: string): Promise<string[]> {
  if (/\.json$/i.test(file)) {
    const res = await validateJson(file, shown);
    return res.problems;
  }
  return validateCsv(file, shown);
}

/** Validate a full content root (`content/` or `--content <dir>`) including collections, catalog, lesson map and seed files. */
export async function validateContentTree(contentDir: string, mapFile: string, cwd = process.cwd()): Promise<ValidationResult> {
  const shownPath = (file: string) => relative(dirname(contentDir), file).split(sep).join('/');
  const problems: string[] = [];
  const read: Record<string, ReadFile[]> = {};
  const checkedSet = new Set<string>();
  let checked = 0;

  for (const [name, collection] of Object.entries(collections)) {
    const glob = collectionGlob(collection);
    if (!glob) continue;
    const folder = resolve(contentDir, relative(join(repoRoot, 'content'), resolve(repoRoot, glob.base)));
    read[name] = [];
    if (!existsSync(folder)) continue;
    for (const relativeFile of globSync(glob.pattern, { cwd: folder }).sort()) {
      const file = join(folder, relativeFile);
      const shown = shownPath(file);
      checkedSet.add(resolve(file));
      checked++;
      const res = await validateJson(file, shown, { kind: 'collection', name: name as keyof typeof collections });
      if (res.data !== undefined) read[name]!.push({ file: shown, id: contentEntryId(relativeFile), data: res.data });
      problems.push(...res.problems);
    }
  }

  // Also check any non-glob seed JSON and CSV files inside contentDir (e.g. breaks, gloves, images, anatomy-function, templates, curriculum).
  const v4Candidate = join(contentDir, 'curriculum/blocks-v4.csv');
  const objCandidate = join(contentDir, 'curriculum/objectives-pilot-v4.csv');
  if (existsSync(v4Candidate) && existsSync(objCandidate)) {
    checkedSet.add(resolve(v4Candidate));
    checkedSet.add(resolve(objCandidate));
    checked += 2;
    const parsed = parseCurriculumV4(readFileSync(v4Candidate, 'utf8'), readFileSync(objCandidate, 'utf8'));
    for (const p of parsed.problems) {
      const target = p.file === 'blocks' ? v4Candidate : objCandidate;
      problems.push(`${shownPath(target)} row ${p.row}: ${p.message}`);
    }
  }

  for (const file of collectFiles(contentDir)) {
    const abs = resolve(file);
    if (checkedSet.has(abs)) continue;
    checked++;
    problems.push(...await validateContentFile(file, shownPath(file)));
  }

  if (existsSync(join(contentDir, 'samples/module-path')) || existsSync(join(contentDir, 'module-path/manifests'))) {
    try {
      loadModulePaths(contentDir, () => {});
    } catch (error) {
      problems.push(`${shownPath(contentDir)}: ${error instanceof Error ? error.message : 'module path could not be loaded'}`);
    }
  }

  const { units, problems: mapProblems } = parseLessonMap(readFileSync(mapFile, 'utf8'));
  for (const problem of mapProblems) problems.push(`${shownPath(mapFile)}: row ${problem.row}: ${problem.message}`);

  const objects = <T extends { id: string; data: unknown }>(files: ReadFile[]): T[] =>
    files.filter((entry) => entry.data !== null && typeof entry.data === 'object' && !Array.isArray(entry.data)) as unknown as T[];
  const lessonFiles = objects<LessonFile & ReadFile>(read.lessons ?? []);
  const cardsFiles = objects<CompanionFile & ReadFile>(read.cards ?? []);
  const fillInFiles = objects<CompanionFile & ReadFile>(read['fill-in'] ?? []);
  const organizerFiles = objects<CompanionFile & ReadFile>(read.organizer ?? []);
  const companions = [...cardsFiles, ...fillInFiles, ...organizerFiles];
  const v4File = existsSync(v4Candidate) ? v4Candidate : null;
  let v4 = undefined;
  if (v4File) {
    try {
      v4 = parseV4Directory(readFileSync(v4File, 'utf8'));
    } catch {
      // Curriculum problems were already recorded with exact file and row numbers above.
    }
  }
  const catalog = buildCatalog({
    lessons: lessonFiles,
    cards: cardsFiles,
    fillIn: fillInFiles,
    organizer: organizerFiles,
    units,
    v4,
  });
  problems.push(...catalog.problems);
  void cwd;
  return { checked, problems: [...new Set(problems)], reportLines: lessonReport(catalog, lessonFiles, companions) };
}

/** Validate any single content file or arbitrary folder passed positionally. */
export async function validateTargets(targets: readonly string[], options: { mapFile: string; cwd?: string }): Promise<ValidationResult> {
  const cwd = options.cwd ?? process.cwd();
  let totalChecked = 0;
  const allProblems: string[] = [];
  let reportLines: string[] = [];

  for (const rawTarget of targets) {
    const abs = resolve(cwd, rawTarget);
    const stat = statSync(abs);

    if (stat.isFile()) {
      const shown = displayPath(abs, dirname(abs), cwd, true);
      totalChecked++;
      if (/\.json$/i.test(abs)) {
        const res = await validateJson(abs, shown);
        allProblems.push(...res.problems);
      } else if (/\.csv$/i.test(abs)) {
        allProblems.push(...await validateCsv(abs, shown));
      } else {
        return {
          checked: 0,
          problems: [],
          reportLines: [],
          emptyMessage: `Only .csv and .json content files can be checked (${shown} is neither).`,
        };
      }
      continue;
    }

    if (stat.isDirectory()) {
      const isFullContentRoot =
        basename(abs) === 'content'
        || (existsSync(join(abs, 'lessons')) && (existsSync(join(abs, 'cards')) || existsSync(join(abs, 'fill-in')) || existsSync(join(abs, 'organizer'))));
      if (isFullContentRoot && targets.length === 1) {
        return validateContentTree(abs, options.mapFile, cwd);
      }
      if (looksLikeBatchFolder(abs)) {
        const res = validateBatchFolder(abs, abs, cwd);
        totalChecked += res.checked;
        allProblems.push(...res.problems);
        continue;
      }

      const files = collectFiles(abs);
      if (!files.length) {
        return {
          checked: 0,
          problems: [],
          reportLines: [],
          emptyMessage: `No .csv or .json files found in ${displayPath(abs, abs, cwd, false)}.`,
        };
      }
      const blocksCsv = files.find((f) => basename(f).toLowerCase() === 'blocks-v4.csv');
      const objCsv = files.find((f) => basename(f).toLowerCase() === 'objectives-pilot-v4.csv');
      const skipCurriculum = new Set<string>();
      if (blocksCsv && objCsv && dirname(blocksCsv) === dirname(objCsv)) {
        skipCurriculum.add(resolve(blocksCsv));
        skipCurriculum.add(resolve(objCsv));
        const parsed = parseCurriculumV4(readFileSync(blocksCsv, 'utf8'), readFileSync(objCsv, 'utf8'));
        for (const p of parsed.problems) {
          const target = p.file === 'blocks' ? blocksCsv : objCsv;
          allProblems.push(`${displayPath(target, abs, cwd, false)} row ${p.row}: ${p.message}`);
        }
      }

      for (const file of files) {
        totalChecked++;
        if (skipCurriculum.has(resolve(file))) continue;
        allProblems.push(...await validateContentFile(file, displayPath(file, abs, cwd, false)));
      }
    }
  }

  return { checked: totalChecked, problems: [...new Set(allProblems)], reportLines };
}
