/**
 * Question blueprint: one row per lesson in the med-surg lesson map, with stable ids and target counts for drafting
 * practice questions. Structural only: ids, counts and labels derived from the map's titles. No clinical content.
 *
 * Regenerate docs/curriculum/question-blueprint.csv (from the repository root):
 *   npx esbuild scripts/question-blueprint.ts --bundle --platform=node --format=esm | node --input-type=module - --write
 * Without --write it prints the CSV instead of writing the file.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { parseLessonMap } from '../src/islands/lessonmap.ts';
import { THINKING_LEVELS, type ThinkingLevel } from '../src/islands/adaptive-learning/module-path.ts';
import { toCsv } from './check-batch/csv.ts';

/**
 * EDITABLE DEFAULTS, not policy. Items per lesson at each thinking level (the levels come from THINKING_LEVELS), and how
 * many of the lesson's items are select-all-that-apply. Change the numbers, then regenerate the CSV.
 */
export const DEFAULT_TARGETS: { readonly levels: Readonly<Record<ThinkingLevel, number>>; readonly sata: number } = {
  levels: { remember: 1, understand: 2, apply: 4, analyze: 2, evaluate: 1 },
  sata: 2,
};

export const MAX_CONCEPT_ID_LENGTH = 80;
export const MAP_PATH = 'docs/curriculum/medsurg-lesson-map.csv';
export const BLUEPRINT_PATH = 'docs/curriculum/question-blueprint.csv';

export const BLUEPRINT_COLUMNS = [
  'lesson_id', 'unit_code', 'unit', 'topic', 'lesson', 'concept_id', 'item_id_prefix', 'target_items',
  ...THINKING_LEVELS.map((level) => `target_${level}`), 'target_sata',
] as const;

/** Lowercase ASCII words joined by single dashes; accents and punctuation removed. */
export function slugify(text: string): string {
  return text.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}

export function conceptId(lessonId: string, title: string): string {
  const head = `ms-${lessonId.toLowerCase()}`;
  const slug = slugify(title);
  const id = slug ? `${head}-${slug}` : head;
  return id.slice(0, MAX_CONCEPT_ID_LENGTH).replace(/-+$/g, '');
}

export function buildBlueprint(mapText: string, targets = DEFAULT_TARGETS): string {
  const { units, problems } = parseLessonMap(mapText);
  if (problems.length > 0) throw new Error(`The lesson map has problems: ${problems.map((p) => `row ${p.row}: ${p.message}`).join('; ')}`);
  const total = THINKING_LEVELS.reduce((sum, level) => sum + targets.levels[level], 0);
  if (targets.sata > total) throw new Error('target_sata cannot exceed target_items.');
  const rows: Record<string, string>[] = [];
  const seen = new Set<string>();
  for (const unit of units) {
    for (const topic of unit.topics) {
      for (const lesson of topic.lessons) {
        const id = conceptId(lesson.lesson_id, lesson.title);
        if (seen.has(id)) throw new Error(`Duplicate concept_id ${id}.`);
        seen.add(id);
        const row: Record<string, string> = {
          lesson_id: lesson.lesson_id, unit_code: unit.id.slice(1), unit: unit.title, topic: topic.title, lesson: lesson.title,
          concept_id: id, item_id_prefix: lesson.lesson_id, target_items: String(total), target_sata: String(targets.sata),
        };
        for (const level of THINKING_LEVELS) row[`target_${level}`] = String(targets.levels[level]);
        rows.push(row);
      }
    }
  }
  return toCsv(BLUEPRINT_COLUMNS, rows);
}

if (process.argv.includes('--write') || process.argv.includes('--print')) {
  const csv = buildBlueprint(readFileSync(MAP_PATH, 'utf8'));
  if (process.argv.includes('--write')) {
    writeFileSync(BLUEPRINT_PATH, csv);
    console.log(`Wrote ${BLUEPRINT_PATH} (${csv.trimEnd().split('\n').length - 1} rows).`);
  } else process.stdout.write(csv);
}
