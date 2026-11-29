/**
 * Batch checker logic (Roadmap Task 3). Pure functions only: no files, no network, so every rule is unit tested.
 * Batch format: docs/BATCHES.md.
 */
import { TECHNIQUES, THINKING_LEVELS } from '../../src/islands/adaptive-learning/module-tags.ts';
import type { CsvRow } from './csv.ts';

export const ITEM_COLUMNS = [
  'item_id',
  'concept_id',
  'stem',
  'choice_a',
  'choice_b',
  'choice_c',
  'choice_d',
  'rationale',
  'fact_ids',
  'source_ids',
] as const;
/**
 * Optional items.csv columns the adaptive module path needs (docs/design/module-mastery-path.md). Optional for now: a
 * batch without them checks exactly as before. The allowed values are the engine's own lists, never a second copy.
 */
export const TAG_COLUMNS = ['concept', 'thinking_level', 'technique'] as const;
/** Optional items.csv column tying an item to its lesson in docs/curriculum/medsurg-lesson-map.csv (like U03-T02-L01). */
export const LESSON_ID_COLUMN = 'lesson_id';
export const KEY_COLUMNS = ['item_id', 'answer'] as const;
export const REVIEWER_COLUMNS = ['item_id', 'answer', 'verdict'] as const;
export const FACT_COLUMNS = ['fact_id', 'source_id'] as const;
export const SOURCE_COLUMNS = ['source_id', 'url'] as const;

/** Every batch needs at least this many independent reviewer files. */
export const MIN_REVIEWERS = 5;
/** Answer balance: warn when a letter's share of correct answers is this many percentage points off an even share. */
export const BALANCE_TOLERANCE_POINTS = 10;
/** Answer balance is only judged on batches at least this big; smaller ones are too noisy to mean anything. */
export const BALANCE_MIN_ITEMS = 20;

const LETTERS = ['A', 'B', 'C', 'D', 'E'] as const;
type Letter = (typeof LETTERS)[number];
/**
 * `single`: one right answer (the default when the optional `type` column is blank or missing). `sata`: select all
 * that apply, scored all-or-nothing, with a rationale for every choice (Christian's decision, 2026-10-31; D-45).
 */
export type ItemType = 'single' | 'sata';
const VERDICTS = new Set(['pass', 'fail', 'pending']);
const ID = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/;
/** The reviewers Task 2's admin screen has a column for. A file with any other name is a typo until proven otherwise. */
export const REVIEWER_ROSTER = [
  'claude_final',
  'claude_sonnet',
  'christian',
  'codex',
  'gemini',
  'gpt1',
  'gpt2',
  'gpt3',
] as const;

export interface BatchInput {
  items: CsvRow[];
  key: CsvRow[];
  /** Reviewer name (from the file name) → that reviewer's rows. */
  reviewers: Record<string, CsvRow[]>;
  facts: CsvRow[];
  sources: CsvRow[];
  /**
   * Every lesson_id in the curriculum map. When given, a lesson_id outside it is an error. When left out, ids are not
   * checked against the map (the blank-id warning still applies).
   */
  lessonIds?: readonly string[];
}

/** The valid id closest to `id` (plain edit distance), or undefined when nothing is reasonably near. */
export function closestLessonId(id: string, valid: readonly string[]): string | undefined {
  const distance = (a: string, b: string): number => {
    let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
    for (let i = 1; i <= a.length; i++) {
      const cur = [i];
      for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j]! + 1, cur[j - 1]! + 1, prev[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = cur;
    }
    return prev[b.length]!;
  };
  let best: string | undefined;
  let bestDistance = Infinity;
  for (const candidate of valid) {
    const d = distance(id.toUpperCase(), candidate.toUpperCase());
    if (d < bestDistance) { best = candidate; bestDistance = d; }
  }
  return bestDistance <= 3 ? best : undefined;
}

export interface ItemResult {
  item_id: string;
  concept_id: string;
  /** What is wrong. Any entry here means the item failed. */
  reasons: string[];
  /** Reviews that haven't come in yet. With no `reasons`, the item is pending: neither passed nor failed. */
  waiting: string[];
}

export interface BatchResult {
  /** Problems with the batch as a whole. Any error here fails every item. */
  batchErrors: string[];
  warnings: string[];
  passed: ItemResult[];
  failed: ItemResult[];
  /** Nothing is wrong, but some reviewer's verdict is still `pending`. A pending item never passes. */
  pending: ItemResult[];
  /** Correct-answer count per letter, over single-answer items that have a usable key. */
  balance: Partial<Record<Letter, number>>;
  /** How many items are select-all-that-apply (they are not counted in `balance`). */
  sata: number;
  /** Reviewer → items where their answer matched the key / items they answered. */
  agreement: Record<string, { matched: number; answered: number }>;
}

const list = (cell: string | undefined): string[] =>
  (cell ?? '')
    .split(';')
    .map((s) => s.trim())
    .filter((s) => s !== '');

const normalize = (text: string): string => text.toLowerCase().replace(/\s+/g, ' ').trim();

/** Letters this item offers: A–D always, E only when the batch has a `choice_e` column and this item fills it. */
function choiceLetters(item: CsvRow): Letter[] {
  return LETTERS.filter((l) => l !== 'E' || (item.choice_e ?? '') !== '');
}

/** The item's type from the optional `type` column, or null when the cell holds something else. */
export function itemType(item: CsvRow): ItemType | null {
  const type = (item.type ?? '').trim().toLowerCase();
  if (type === '' || type === 'single') return 'single';
  if (type === 'sata') return 'sata';
  return null;
}

/**
 * The letters in a select-all-that-apply answer cell, separated by `;` ("A;C;D"). Case, spaces and order don't
 * matter. Returns the sorted letters, or a problem: no letters, an empty place between `;`, one that isn't a choice,
 * or the same letter twice. Single-answer cells never come here: they must be exactly one letter, as before D-45.
 */
export function answerLetters(cell: string, offered: readonly Letter[]): { letters: Letter[] } | { problem: string } {
  if (cell.trim() === '') return { problem: 'is empty' };
  const parts = cell.split(';').map((p) => p.trim().toUpperCase());
  if (parts.some((p) => p === '')) return { problem: `"${cell}" has an empty place between ;` };
  const outside = parts.filter((p) => !(offered as readonly string[]).includes(p));
  if (outside.length > 0) return { problem: `"${cell}" is not one of the choices (${offered.join(', ')})` };
  if (new Set(parts).size !== parts.length) return { problem: `"${cell}" names a choice twice` };
  return { letters: [...(parts as Letter[])].sort() };
}

/**
 * Offline link check: an https address with a host and no user name or password in it. It does not prove the page
 * exists; `--check-links` does that (see check_batch.ts).
 */
export function linkProblem(url: string): string | null {
  if (url === '') return 'has no url';
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return `url "${url}" is not a valid address`;
  }
  if (parsed.protocol !== 'https:') return `url "${url}" must start with https://`;
  if (parsed.hostname === '' || !parsed.hostname.includes('.')) return `url "${url}" has no proper site name`;
  if (parsed.username !== '' || parsed.password !== '') return `url "${url}" must not contain a user name or password`;
  return null;
}

/** Indexes rows by an id column, recording blank, malformed and duplicate ids as batch errors. */
function index(rows: CsvRow[], column: string, file: string, errors: string[]): Map<string, CsvRow> {
  const map = new Map<string, CsvRow>();
  rows.forEach((row, i) => {
    const id = row[column] ?? '';
    if (!ID.test(id)) {
      errors.push(`${file} row ${i + 2}: ${column} "${id}" is blank or uses characters other than letters, digits, . _ -`);
    } else if (map.has(id)) {
      errors.push(`${file}: ${column} "${id}" appears more than once`);
    } else {
      map.set(id, row);
    }
  });
  return map;
}

export function checkBatch(input: BatchInput): BatchResult {
  const batchErrors: string[] = [];
  const warnings: string[] = [];

  const reviewerNames = Object.keys(input.reviewers).sort();
  for (const name of reviewerNames) {
    if (!(REVIEWER_ROSTER as readonly string[]).includes(name)) {
      batchErrors.push(
        `reviewer file "${name}.csv": not a known reviewer (expected one of ${REVIEWER_ROSTER.join(', ')}); check for a typo`,
      );
    }
  }
  if (reviewerNames.length < MIN_REVIEWERS) {
    batchErrors.push(`found ${reviewerNames.length} reviewer file(s); at least ${MIN_REVIEWERS} are required`);
  }
  if (input.items.length === 0) batchErrors.push('items.csv has no items');

  const items = index(input.items, 'item_id', 'items.csv', batchErrors);
  const key = index(input.key, 'item_id', 'key.csv', batchErrors);
  const facts = index(input.facts, 'fact_id', 'facts.csv', batchErrors);
  const sources = index(input.sources, 'source_id', 'sources.csv', batchErrors);
  const reviews = new Map(
    reviewerNames.map((name) => [name, index(input.reviewers[name] ?? [], 'item_id', `reviewers/${name}.csv`, batchErrors)]),
  );

  // Rows that point at items the batch doesn't have.
  for (const id of key.keys()) if (!items.has(id)) batchErrors.push(`key.csv has an answer for unknown item "${id}"`);
  for (const [name, rows] of reviews) {
    for (const id of rows.keys()) {
      if (!items.has(id)) batchErrors.push(`reviewers/${name}.csv reviews unknown item "${id}"`);
    }
  }

  // Sources and facts are checked once; items that cite a broken one fail.
  const badSources = new Map<string, string>();
  for (const [id, source] of sources) {
    const problem = linkProblem(source.url ?? '');
    if (problem) badSources.set(id, `source "${id}" ${problem}`);
  }
  const badFacts = new Map<string, string>();
  for (const [id, fact] of facts) {
    const src = fact.source_id ?? '';
    if (!sources.has(src)) badFacts.set(id, `fact "${id}" cites unknown source "${src}"`);
    else if (badSources.has(src)) badFacts.set(id, `fact "${id}" cites a broken source: ${badSources.get(src)}`);
  }

  // Duplicate stems across the batch (ignoring case and spacing).
  const stemOwners = new Map<string, string[]>();
  for (const [id, item] of items) {
    const stem = normalize(item.stem ?? '');
    if (stem !== '') stemOwners.set(stem, [...(stemOwners.get(stem) ?? []), id]);
  }

  const balance: Partial<Record<Letter, number>> = {};
  let sataCount = 0;
  const agreement: BatchResult['agreement'] = Object.fromEntries(
    reviewerNames.map((n) => [n, { matched: 0, answered: 0 }]),
  );
  const results: ItemResult[] = [];

  for (const [id, item] of items) {
    const reasons: string[] = [];
    const waiting: string[] = [];
    const letters = choiceLetters(item);

    if (!ID.test(item.concept_id ?? '')) reasons.push('concept_id is blank or malformed');
    if ((item.stem ?? '') === '') reasons.push('the question (stem) is empty');
    if ((item.rationale ?? '') === '') reasons.push('the rationale is missing');

    const seenChoices = new Map<string, Letter>();
    for (const l of letters) {
      const text = normalize(item[`choice_${l.toLowerCase()}`] ?? '');
      if (text === '') {
        reasons.push(`choice ${l} is empty`);
        continue;
      }
      const twin = seenChoices.get(text);
      if (twin) reasons.push(`choices ${twin} and ${l} are the same`);
      else seenChoices.set(text, l);
    }

    // Adaptive-path tags: a value that is present must be an allowed one (an error); a missing one only warns.
    const rowNumber = input.items.indexOf(item) + 2;
    const hasTagColumns = TAG_COLUMNS.some((c) => input.items.some((it) => c in it));
    const level = item.thinking_level ?? '';
    if (level !== '' && !(THINKING_LEVELS as readonly string[]).includes(level)) {
      reasons.push(`items.csv row ${rowNumber}: thinking_level "${level}" is not allowed; use one of ${THINKING_LEVELS.join(', ')}`);
    }
    const technique = item.technique ?? '';
    if (technique !== '' && !(TECHNIQUES as readonly string[]).includes(technique)) {
      reasons.push(`items.csv row ${rowNumber}: technique "${technique}" is not allowed; use one of ${TECHNIQUES.join(', ')}`);
    }
    if (hasTagColumns) {
      const missing = TAG_COLUMNS.filter((c) => (item[c] ?? '') === '');
      if (missing.length > 0) {
        warnings.push(
          `items.csv row ${rowNumber} (${id}): no ${missing.join(', ')}; the item cannot join the adaptive path until it is tagged`,
        );
      }
    }

    // Lesson link: present ids must exist in the curriculum map (when the map is supplied); a blank one only warns.
    if (input.items.some((it) => LESSON_ID_COLUMN in it)) {
      const lessonId = (item[LESSON_ID_COLUMN] ?? '').trim();
      if (lessonId === '') {
        warnings.push(`items.csv row ${rowNumber} (${id}): no lesson_id; the item cannot join the adaptive path until it is tied to a lesson`);
      } else if (input.lessonIds && !input.lessonIds.includes(lessonId)) {
        const near = closestLessonId(lessonId, input.lessonIds);
        reasons.push(`items.csv row ${rowNumber}: lesson_id "${lessonId}" is not in the curriculum map${near ? `; did you mean ${near}?` : ''}`);
      }
    }

    const sameStem = (stemOwners.get(normalize(item.stem ?? '')) ?? []).filter((other) => other !== id);
    if (sameStem.length > 0) reasons.push(`same question as ${sameStem.join(', ')}`);

    const factIds = list(item.fact_ids);
    if (factIds.length === 0) reasons.push('cites no fact ids');
    for (const f of factIds) {
      if (!facts.has(f)) reasons.push(`unknown fact id "${f}"`);
      else if (badFacts.has(f)) reasons.push(badFacts.get(f) as string);
    }
    const sourceIds = list(item.source_ids);
    if (sourceIds.length === 0) reasons.push('cites no sources');
    for (const s of sourceIds) {
      if (!sources.has(s)) reasons.push(`unknown source id "${s}"`);
      else if (badSources.has(s)) reasons.push(badSources.get(s) as string);
    }

    const type = itemType(item);
    if (type === null) reasons.push(`type "${item.type ?? ''}" must be single or sata (blank means single)`);
    const sata = type === 'sata';
    if (sata) sataCount += 1;
    // Every choice on every question needs its own rationale: students see why each choice is right or not once they
    // have answered (D-45), and the importer refuses an item without them, so the checker must never pass one.
    for (const l of letters) {
      if ((item[`rationale_${l.toLowerCase()}`] ?? '').trim() === '') {
        reasons.push(`choice ${l} has no rationale (rationale_${l.toLowerCase()}); every choice needs one`);
      }
    }

    const keyCell = key.get(id)?.answer ?? '';
    // The key: one letter on a single-answer item (checked exactly as before D-45), a `;` list on a sata item.
    let answer: string | null = null;
    if (keyCell === '') reasons.push('has no answer in key.csv');
    else if (!sata) {
      const single = keyCell.toUpperCase();
      const asList = answerLetters(keyCell, letters);
      if ((letters as string[]).includes(single)) answer = single;
      else if (!('problem' in asList) && asList.letters.length > 1) {
        reasons.push(`key gives ${asList.letters.join(';')} but the item is single-answer; set type to sata for select-all-that-apply`);
      } else reasons.push(`key answer "${single}" is not one of the choices (${letters.join(', ')})`);
    } else {
      const keyAnswer = answerLetters(keyCell, letters);
      if ('problem' in keyAnswer) reasons.push(`key answer ${keyAnswer.problem}`);
      else answer = keyAnswer.letters.join(';');
    }
    const keyed = answer !== null;
    if (keyed && !sata) balance[answer as Letter] = (balance[answer as Letter] ?? 0) + 1;

    for (const [name, rows] of reviews) {
      const review = rows.get(id);
      if (!review) {
        reasons.push(`${name}: no review`);
        continue;
      }
      const verdict = (review.verdict ?? '').toLowerCase();
      // A single-answer review is exactly one letter, as before D-45; a sata review is a `;` list.
      const single = (review.answer ?? '').toUpperCase();
      const given = sata ? answerLetters(review.answer ?? '', letters) : null;
      const picked = sata ? (given && !('problem' in given) ? given.letters.join(';') : null) : (letters as string[]).includes(single) ? single : null;
      if (picked === null) {
        reasons.push(
          sata
            ? `${name}: answer "${review.answer ?? ''}" must be letters from the choices, separated by ;`
            : `${name}: answer "${review.answer ?? ''}" is not one of the choices`,
        );
      } else {
        // All-or-nothing: a reviewer matches only by picking exactly the key's letters.
        agreement[name]!.answered += 1;
        if (keyed && picked === answer) agreement[name]!.matched += 1;
        else if (keyed) reasons.push(`${name}: answered ${picked}, key says ${answer}`);
      }
      if (!VERDICTS.has(verdict)) reasons.push(`${name}: verdict "${review.verdict ?? ''}" must be pass, fail or pending`);
      else if (verdict === 'fail') reasons.push(`${name}: marked it fail`);
      else if (verdict === 'pending') waiting.push(`${name}: review still pending`);
    }

    results.push({ item_id: id, concept_id: item.concept_id ?? '', reasons, waiting });
  }

  // Balance is judged over single-answer items only: a select-all-that-apply key has several letters.
  const keyedTotal = Object.values(balance).reduce((a, b) => a + b, 0);
  if (keyedTotal >= BALANCE_MIN_ITEMS) {
    // Every item offers A–D; E counts only if some single-answer item offers it.
    const offered = LETTERS.filter(
      (l) => l !== 'E' || [...items.values()].some((it) => itemType(it) === 'single' && (it.choice_e ?? '') !== ''),
    );
    const even = 100 / offered.length;
    for (const l of offered) {
      const share = ((balance[l] ?? 0) / keyedTotal) * 100;
      if (Math.abs(share - even) > BALANCE_TOLERANCE_POINTS) {
        warnings.push(
          `answer balance: ${l} is correct in ${share.toFixed(0)}% of items (an even share is ${even.toFixed(0)}%)`,
        );
      }
    }
  } else if (keyedTotal > 0) {
    warnings.push(`answer balance not judged: fewer than ${BALANCE_MIN_ITEMS} keyed single-answer items`);
  }

  if (batchErrors.length > 0) {
    for (const r of results) r.reasons.unshift('the batch has errors (see report)');
  }
  return {
    batchErrors,
    warnings,
    passed: results.filter((r) => r.reasons.length === 0 && r.waiting.length === 0),
    failed: results.filter((r) => r.reasons.length > 0),
    pending: results.filter((r) => r.reasons.length === 0 && r.waiting.length > 0),
    balance,
    sata: sataCount,
    agreement,
  };
}
