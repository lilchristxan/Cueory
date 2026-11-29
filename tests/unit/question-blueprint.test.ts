import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { THINKING_LEVELS } from '../../src/islands/adaptive-learning/module-path';
import { parseLessonMap } from '../../src/islands/lessonmap';
import { parseCsv } from '../../scripts/check-batch/csv';
import { BLUEPRINT_PATH, MAP_PATH, buildBlueprint, conceptId, slugify } from '../../scripts/question-blueprint';

const mapText = readFileSync(MAP_PATH, 'utf8');
const committed = readFileSync(BLUEPRINT_PATH, 'utf8');
const rows = parseCsv(committed);
const lessonCount = parseLessonMap(mapText).units.flatMap((u) => u.topics).reduce((n, t) => n + t.lessons.length, 0);

describe('question blueprint', () => {
  it('matches a fresh run of the script', () => {
    expect(committed).toBe(buildBlueprint(mapText));
  });
  it('has one row per lesson in the map', () => {
    expect(lessonCount).toBe(351);
    expect(rows).toHaveLength(lessonCount);
  });
  it('has unique, valid concept ids of at most 80 characters', () => {
    const ids = rows.map((r) => r.concept_id!);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) {
      expect(id).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
      expect(id.length).toBeLessThanOrEqual(80);
    }
  });
  it('uses the lesson id as the item id prefix', () => {
    for (const r of rows) expect(r.item_id_prefix).toBe(r.lesson_id);
  });
  it('level targets add up to target_items and sata fits inside it', () => {
    for (const r of rows) {
      const sum = THINKING_LEVELS.reduce((n, level) => n + Number(r[`target_${level}`]), 0);
      expect(sum).toBe(Number(r.target_items));
      expect(Number(r.target_sata)).toBeLessThanOrEqual(Number(r.target_items));
    }
  });
  it('builds ids without accents, punctuation or trailing dashes', () => {
    expect(slugify('Café: A/B, "tests"!')).toBe('cafe-a-b-tests');
    const id = conceptId('U01-T01-L01', 'x'.repeat(79) + ' tail');
    expect(id.length).toBeLessThanOrEqual(80);
    expect(id.endsWith('-')).toBe(false);
  });
});
