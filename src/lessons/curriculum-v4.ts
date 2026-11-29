/**
 * Curriculum draft 4 loader. Pure and import-light: takes CSV text, returns modules and blocks, never throws on data
 * problems (they are listed in `problems`). Ids and titles only; no clinical content is created here.
 * Files: content/curriculum/blocks-v4.csv and content/curriculum/objectives-pilot-v4.csv (docs/curriculum/README.md).
 */
import { CsvError, parseRows } from '../../scripts/check-batch/csv.ts';
import type { MapUnit } from '../islands/lessonmap';

export const BLOCK_COLUMNS = ['track', 'course', 'module', 'module_title', 'block_id', 'block_title', 'scope', 'tags', 'default_wave', 'retired', 'pointer'] as const;
export const OBJECTIVE_COLUMNS = ['objective_id', 'step', 'objective', 'block_id', 'required_before', 'recommended_before', 'risk', 'release_wave', 'note'] as const;
export const DEFAULT_COURSE = 'Med-Surg I';

export interface V4Objective {
  id: string;
  /** Kept as text: the pilot uses steps like "10a". */
  step: string;
  text: string;
  /** Objective ids found in the cell; free-text notes such as "(units, just in time)" are dropped. */
  requiredBefore: string[];
  recommendedBefore: string[];
  risk: string;
}
export interface V4Block {
  id: string;
  title: string;
  scope: string;
  /** default_wave; NaN is never produced: an unreadable wave is reported and stored as 0. */
  wave: number;
  /** True for rows that only point to another course (for example M03-L08 to Med Math); not a lesson. */
  pointer: boolean;
  objectives: V4Objective[];
}
export interface V4Module { id: string; title: string; blocks: V4Block[] }
export interface V4Problem { file: 'blocks' | 'objectives'; row: number; message: string }
export interface ParsedCurriculumV4 { course: string; modules: V4Module[]; /** Retired block ids: reserved, never lessons. */ retired: string[]; problems: V4Problem[] }

const BOOL = /^(true|false)$/i;
const BLOCK_ID = /^(M\d{2})-L\d{2}$/;
const OBJECTIVE_ID = /\b[A-Z]{1,2}\d{2}-L\d{2}-O\d{2}\b/g;

function read(text: unknown, columns: readonly string[], file: V4Problem['file'], problems: V4Problem[]): string[][] {
  const fail = (row: number, message: string) => { problems.push({ file, row, message }); return []; };
  if (typeof text !== 'string') return fail(1, 'The file must be CSV text.');
  let records: string[][];
  try { records = parseRows(text); }
  catch (error) {
    const message = error instanceof CsvError ? error.message : 'The CSV could not be read.';
    return fail(Number(/^line (\d+):/.exec(message)?.[1] ?? 1), message);
  }
  const [header, ...body] = records;
  if (!header || header.length !== columns.length || header.some((value, i) => value.trim() !== columns[i])) {
    return fail(1, `Use the exact header: ${columns.join(',')}.`);
  }
  return body;
}

/** Rows are numbered as nonblank records, the header being row 1. Blocks of other courses are ignored. */
export function parseCurriculumV4(blocksCsv: string, objectivesCsv: string, course: string = DEFAULT_COURSE): ParsedCurriculumV4 {
  const problems: V4Problem[] = [];
  const modules: V4Module[] = [];
  const byModule = new Map<string, V4Module>();
  const blockById = new Map<string, V4Block>();
  const retiredIds = new Set<string>();
  const otherCourse = new Set<string>();

  read(blocksCsv, BLOCK_COLUMNS, 'blocks', problems).forEach((fields, index) => {
    const row = index + 2;
    const report = (message: string) => problems.push({ file: 'blocks', row, message });
    if (fields.length !== BLOCK_COLUMNS.length) return report(`The row must have exactly ${BLOCK_COLUMNS.length} fields.`);
    const [, rowCourse, moduleId, moduleTitle, blockId, title, scope, , wave, retired, pointer] = fields.map(v => v.trim()) as string[];
    if (rowCourse !== course) { if (blockId) otherCourse.add(blockId); return; }
    const before = problems.length;
    const match = BLOCK_ID.exec(blockId!);
    if (!blockId) report('The block_id is missing.');
    else if (!match) report(`The block_id "${blockId}" must look like M05-L02.`);
    if (!moduleId) report('The module is missing.');
    else if (match && match[1] !== moduleId) report(`Module/course mismatch: block ${blockId} sits under module ${moduleId}.`);
    if (!moduleTitle) report('The module_title is missing.');
    if (!title) report('The block_title is missing.');
    if (!BOOL.test(retired!) || !BOOL.test(pointer!)) report('retired and pointer must be True or False.');
    const waveNumber = Number(wave);
    if (!Number.isInteger(waveNumber) || waveNumber < 0) report(`default_wave "${wave}" must be a whole number.`);
    if (blockId && blockById.has(blockId) || blockId && retiredIds.has(blockId)) report(`Duplicate block_id ${blockId}; this copy is omitted.`);
    if (problems.length !== before) return;
    if (/^true$/i.test(retired!)) { retiredIds.add(blockId!); return; }
    let module = byModule.get(moduleId!);
    if (!module) {
      module = { id: moduleId!, title: moduleTitle!, blocks: [] };
      byModule.set(moduleId!, module);
      modules.push(module);
    } else if (module.title !== moduleTitle) {
      return report(`Module ${moduleId} has two titles ("${module.title}" and "${moduleTitle}"); this row is omitted.`);
    }
    const block: V4Block = { id: blockId!, title: title!, scope: scope!, wave: waveNumber, pointer: /^true$/i.test(pointer!), objectives: [] };
    module.blocks.push(block);
    blockById.set(blockId!, block);
  });

  const seenObjectives = new Set<string>();
  const ids = (cell: string) => [...new Set(cell.match(OBJECTIVE_ID) ?? [])];
  read(objectivesCsv, OBJECTIVE_COLUMNS, 'objectives', problems).forEach((fields, index) => {
    const row = index + 2;
    const report = (message: string) => problems.push({ file: 'objectives', row, message });
    if (fields.length !== OBJECTIVE_COLUMNS.length) return report(`The row must have exactly ${OBJECTIVE_COLUMNS.length} fields.`);
    const [id, step, text, blockId, required, recommended, risk] = fields.map(v => v.trim()) as string[];
    if (!id) return report('The objective_id is missing.');
    if (seenObjectives.has(id)) return report(`Duplicate objective_id ${id}; this copy is omitted.`);
    seenObjectives.add(id);
    if (!text) return report(`Objective ${id} has no text.`);
    const block = blockById.get(blockId!);
    if (!block) {
      if (!blockId) return report(`Objective ${id} has no block_id.`);
      if (retiredIds.has(blockId)) return report(`Objective ${id} points at retired block ${blockId}.`);
      if (otherCourse.has(blockId)) return report(`Objective ${id} points at block ${blockId}, which belongs to another course than ${course}.`);
      return report(`Objective ${id} points at unknown block ${blockId}.`);
    }
    if (!id.startsWith(`${blockId}-O`)) report(`Objective ${id} does not start with its block id ${blockId}.`);
    block.objectives.push({ id, step: step!, text, requiredBefore: ids(required!), recommendedBefore: ids(recommended!), risk: risk! });
  });

  problems.sort((a, b) => (a.file === b.file ? a.row - b.row : a.file < b.file ? -1 : 1));
  return { course, modules, retired: [...retiredIds], problems };
}

export interface ToMapUnitsOptions { /** Include pointer rows (not lessons). Default false. */ includePointers?: boolean }

/**
 * MapUnit adapter for the course guide and unit pages. Id convention: the unit id is the module id as written,
 * upper case ("M05"), the topic id is "<module>-T01" and the lesson_id is the block id ("M05-L02"), so progress and
 * the private question bank share one key. The guide only compares ids, so any stable string works. One topic per
 * module, named after the module. `row` is the block's order in the course (1-based). Empty modules are dropped.
 */
export function toMapUnits(modules: readonly V4Module[], options: ToMapUnitsOptions = {}): MapUnit[] {
  let row = 0;
  return modules.flatMap((module) => {
    const lessons = module.blocks
      .filter(block => options.includePointers || !block.pointer)
      .map(block => ({ lesson_id: block.id, title: block.title, row: ++row }));
    return lessons.length ? [{ id: module.id, title: module.title, topics: [{ id: `${module.id}-T01`, title: module.title, lessons }] }] : [];
  });
}

/** What the lesson catalog needs to check a draft 4 id: the active blocks and the retired ids. */
export type V4Directory = Pick<ParsedCurriculumV4, 'modules' | 'retired'>;

/** Reads only blocks-v4.csv. Data problems throw, so a broken curriculum fails the build or the check loudly. */
export function parseV4Directory(blocksCsv: string): V4Directory {
  const { modules, retired, problems } = parseCurriculumV4(blocksCsv, OBJECTIVE_COLUMNS.join(',') + '\n');
  if (problems.length) {
    throw new Error('the curriculum cannot be published: ' + problems.map((problem) => `${problem.file} row ${problem.row}: ${problem.message}`).join('; '));
  }
  return { modules, retired };
}
