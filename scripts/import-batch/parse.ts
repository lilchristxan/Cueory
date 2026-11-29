/** Pure batch parsing. Reads no files, writes no database rows and never invents missing question data. */
import { createHash } from 'node:crypto';
import {
  answerLetters,
  checkBatch,
  ITEM_COLUMNS,
  itemType,
  KEY_COLUMNS,
  type BatchInput,
  type ItemType,
} from '../check-batch/check.ts';
import { CsvError, parseCsv, type CsvRow } from '../check-batch/csv.ts';

type ChoiceId = 'a' | 'b' | 'c' | 'd' | 'e';
export interface ImportItem {
  id: string;
  conceptId: string;
  type: ItemType;
  stem: string;
  rationale: string;
  choices: { id: ChoiceId; text: string }[];
  key: ChoiceId[];
  rationales: Partial<Record<ChoiceId, string>>;
  sourceIds: string[];
  /** Adaptive-path tags, carried through as written. Present only when the batch filled them in. */
  concept?: string;
  thinkingLevel?: string;
  technique?: string;
  /** The lesson (docs/curriculum/medsurg-lesson-map.csv) the item belongs to, as written. */
  lessonId?: string;
  version: 1;
}
export interface ImportProblem {
  file: 'passed.csv' | 'items.csv' | 'key.csv';
  /** CSV record number, including the header. Syntax errors use the CSV reader's reported line. */
  row: number;
  message: string;
}
export interface ParsedBatch { items: ImportItem[]; problems: ImportProblem[] }
/**
 * The rest of the batch the checker saw: the reviewer files (by reviewer name), facts.csv and sources.csv, as parsed
 * rows. The importer needs them to run the checker again itself rather than trust that it was run (Task C8).
 */
export type Recheck = Pick<BatchInput, 'reviewers' | 'facts' | 'sources' | 'lessonIds'>;
export interface BatchFiles { itemsCsv: string; keyCsv: string; recheck: Recheck }

const ID = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/;
const LETTERS = ['A', 'B', 'C', 'D', 'E'] as const;
const normalize = (value: string) => value.toLowerCase().replace(/\s+/gu, ' ').trim();

// Canonical column order for the per-item integrity hash. Absent optional columns contribute ''.
// The checker writes this hash to passed.csv; the importer recomputes it to detect edits after review.
const HASH_COLUMNS = [
  'item_id', 'concept_id', 'type', 'stem',
  'choice_a', 'choice_b', 'choice_c', 'choice_d', 'choice_e',
  'rationale', 'rationale_a', 'rationale_b', 'rationale_c', 'rationale_d', 'rationale_e',
  'fact_ids', 'source_ids', 'answer',
] as const;

/** SHA-256 of the canonical item JSON (item row + answer), used to detect post-review edits. */
export function itemHash(itemRow: CsvRow, keyRow: CsvRow): string {
  const canonical: Record<string, string> = {};
  for (const col of HASH_COLUMNS) {
    canonical[col] = col === 'answer' ? (keyRow[col] ?? '') : (itemRow[col] ?? '');
  }
  return createHash('sha256').update(JSON.stringify(canonical)).digest('hex');
}

function itemFromRows(item: CsvRow, key: CsvRow, itemRow: number, keyRow: number, problems: ImportProblem[]): ImportItem | undefined {
  const before = problems.length;
  const itemProblem = (message: string) => problems.push({ file: 'items.csv', row: itemRow, message });
  const keyProblem = (message: string) => problems.push({ file: 'key.csv', row: keyRow, message });
  if (!ID.test(item.item_id ?? '')) itemProblem('use an item id of up to 64 letters, digits, dots, underscores or hyphens, starting with a letter or digit.');
  if (!ID.test(item.concept_id ?? '')) itemProblem('use a concept id of up to 64 letters, digits, dots, underscores or hyphens, starting with a letter or digit.');
  const type = itemType(item);
  if (type === null) itemProblem('choose single or sata for the question type.');
  if (!item.stem) itemProblem('fill in the stem.');
  if (!item.rationale) itemProblem('fill in the main rationale.');
  const choices: ImportItem['choices'] = [];
  const rationales: ImportItem['rationales'] = {};
  const offered: (typeof LETTERS[number])[] = [];
  const seen = new Set<string>();
  for (const letter of LETTERS) {
    const id = letter.toLowerCase() as ChoiceId;
    const text = item[`choice_${id}`] ?? '';
    if (letter === 'E' && !text) continue;
    if (!text) { itemProblem(`fill in choice ${id}.`); continue; }
    offered.push(letter);
    const normalized = normalize(text);
    if (seen.has(normalized)) itemProblem('give each choice different text, including when capitals or spacing change.');
    seen.add(normalized);
    const rationale = item[`rationale_${id}`];
    if (!rationale) {
      itemProblem(`fill in the rationale for choice ${id}; the main rationale cannot replace it.`);
    } else {
      rationales[id] = rationale;
    }
    choices.push({ id, text });
  }
  const answer = answerLetters(key.answer ?? '', offered);
  if ('problem' in answer) keyProblem('the key must name at least one offered choice, separated by semicolons, with no repeats or empty places.');
  else if (type === 'single' && answer.letters.length !== 1) keyProblem('a single-answer question needs exactly one choice in its key.');
  const sourceIds = (item.source_ids ?? '').split(';').map(value => value.trim()).filter(Boolean);
  if (!sourceIds.length || sourceIds.some(value => !ID.test(value))) itemProblem('give at least one valid source id, separated by semicolons.');
  const factIds = (item.fact_ids ?? '').split(';').map(value => value.trim()).filter(Boolean);
  if (!factIds.length || factIds.some(value => !ID.test(value))) itemProblem('give at least one valid fact id, separated by semicolons.');
  if (problems.length !== before || type === null || 'problem' in answer) return;
  return {
    id: item.item_id, conceptId: item.concept_id, type, stem: item.stem, rationale: item.rationale, choices,
    key: answer.letters.map(letter => letter.toLowerCase() as ChoiceId), rationales, sourceIds, version: 1,
    ...(item.concept ? { concept: item.concept } : {}),
    ...(item.thinking_level ? { thinkingLevel: item.thinking_level } : {}),
    ...(item.technique ? { technique: item.technique } : {}),
    ...(item.lesson_id ? { lessonId: item.lesson_id } : {}),
  };
}

function readCsv(text: string, columns: readonly string[], file: ImportProblem['file'], problems: ImportProblem[]): CsvRow[] {
  try {
    return parseCsv(text, columns);
  } catch (error) {
    const message = error instanceof CsvError ? error.message : 'the file could not be read as CSV text.';
    const location = /^(?:line|row) (\d+):/.exec(message);
    problems.push({ file, row: location ? Number(location[1]) : 1, message });
    return [];
  }
}
interface IndexedRow { data: CsvRow; row: number }
function index(rows: CsvRow[]): Map<string, IndexedRow[]> {
  const byId = new Map<string, IndexedRow[]>();
  rows.forEach((data, position) => {
    const entries = byId.get(data.item_id) ?? [];
    entries.push({ data, row: position + 2 });
    byId.set(data.item_id, entries);
  });
  return byId;
}

/** passed.csv is an ID allowlist, never a source of question text or an answer key. */
export function parsePassed(passedCsv: string, batch?: BatchFiles): ParsedBatch {
  const result: ParsedBatch = { items: [], problems: [] };
  if (!batch || typeof batch.itemsCsv !== 'string' || typeof batch.keyCsv !== 'string') {
    result.problems.push({ file: 'passed.csv', row: 1, message: 'the original items.csv and key.csv texts are needed; passed.csv contains only ids.' });
    return result;
  }
  if (!batch.recheck || typeof batch.recheck.reviewers !== 'object' || !Array.isArray(batch.recheck.facts) || !Array.isArray(batch.recheck.sources)) {
    result.problems.push({ file: 'passed.csv', row: 1, message: 'the reviewer files, facts.csv and sources.csv are needed to check the batch again before importing; nothing was imported.' });
    return result;
  }
  const passed = readCsv(passedCsv, ['item_id', 'concept_id'], 'passed.csv', result.problems);
  const items = readCsv(batch.itemsCsv, ITEM_COLUMNS, 'items.csv', result.problems);
  const keys = readCsv(batch.keyCsv, KEY_COLUMNS, 'key.csv', result.problems);
  if (result.problems.length) return result;
  const approved = index(passed);
  const itemIndex = index(items);
  const keyIndex = index(keys);
  passed.forEach((entry, position) => {
    const row = position + 2;
    const problem = (message: string) => result.problems.push({ file: 'passed.csv', row, message });
    if (!ID.test(entry.item_id) || !ID.test(entry.concept_id)) {
      problem('give both the item and concept a valid id: up to 64 letters, digits, dots, underscores or hyphens, starting with a letter or digit.');
      return;
    }
    if (approved.get(entry.item_id)!.length !== 1) { problem('this item id is listed more than once; list it only once.'); return; }
    const original = itemIndex.get(entry.item_id) ?? [];
    const key = keyIndex.get(entry.item_id) ?? [];
    if (original.length !== 1 || key.length !== 1) {
      if (!original.length) problem('this id has no matching row in items.csv.');
      else if (original.length > 1) problem('this id has more than one matching row in items.csv; the row is ambiguous.');
      if (!key.length) problem('this id has no matching row in key.csv.');
      else if (key.length > 1) problem('this id has more than one matching row in key.csv; the row is ambiguous.');
      return;
    }
    if (original[0].data.concept_id !== entry.concept_id) {
      problem(`the concept id must match items.csv row ${original[0].row}.`);
      return;
    }
    if (!entry.hash) {
      problem('this item is missing its hash; re-run the batch checker to generate it before importing.');
      return;
    }
    const expected = itemHash(original[0].data, key[0].data);
    if (expected !== entry.hash) {
      problem('the item hash does not match; the question may have changed since it passed review.');
      return;
    }
    const parsed = itemFromRows(original[0].data, key[0].data, original[0].row, key[0].row, result.problems);
    if (parsed) result.items.push(parsed);
  });

  // Never trust that the checker was run, or that nothing changed since: run it again on exactly these files. An item
  // goes in only if the checker passes it now, and a batch the checker refuses as a whole imports nothing.
  if (result.items.length > 0) {
    const checked = checkBatch({ items, key: keys, reviewers: batch.recheck.reviewers, facts: batch.recheck.facts, sources: batch.recheck.sources, lessonIds: batch.recheck.lessonIds });
    if (checked.batchErrors.length > 0) {
      result.problems.push({ file: 'passed.csv', row: 1, message: `the batch does not pass its check, so nothing was imported: ${checked.batchErrors.join('; ')}.` });
      result.items = [];
      return result;
    }
    const passedNow = new Set(checked.passed.map(entry => entry.item_id));
    const waiting = new Map([...checked.failed, ...checked.pending].map(entry => [entry.item_id, [...entry.reasons, ...entry.waiting]]));
    result.items = result.items.filter(item => {
      if (passedNow.has(item.id)) return true;
      const row = passed.findIndex(entry => entry.item_id === item.id) + 2;
      const why = waiting.get(item.id)?.join('; ') ?? 'it is not in the checker\'s passed list';
      result.problems.push({ file: 'passed.csv', row, message: `the batch checker does not pass this item now: ${why}.` });
      return false;
    });
  }
  return result;
}
