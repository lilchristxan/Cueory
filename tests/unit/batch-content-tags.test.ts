import { describe, expect, it } from 'vitest';
import { checkBatch, ITEM_COLUMNS, KEY_COLUMNS, REVIEWER_ROSTER, TAG_COLUMNS, type BatchInput } from '../../scripts/check-batch/check';
import { passedCsv } from '../../scripts/check-batch/report';
import { toCsv, type CsvRow } from '../../scripts/check-batch/csv';
import { parsePassed, type BatchFiles } from '../../scripts/import-batch/parse';
import { TECHNIQUES, THINKING_LEVELS } from '../../src/islands/adaptive-learning/module-path';

// Made-up placeholder data only: no clinical content belongs in tests (CLAUDE.md rule 5).
const base = (n: number, over: CsvRow = {}): CsvRow => ({
  item_id: `q${n}`, concept_id: 'c1', stem: `Placeholder question ${n}?`,
  choice_a: 'Option one', choice_b: 'Option two', choice_c: 'Option three', choice_d: 'Option four',
  rationale: 'Placeholder rationale.', rationale_a: 'Reason A.', rationale_b: 'Reason B.', rationale_c: 'Reason C.', rationale_d: 'Reason D.',
  fact_ids: 'f1', source_ids: 's1', ...over,
});
const batchOf = (items: CsvRow[]): BatchInput => {
  const key = items.map((it) => ({ item_id: it.item_id!, answer: 'A' }));
  return {
    items, key,
    facts: [{ fact_id: 'f1', source_id: 's1' }],
    sources: [{ source_id: 's1', url: 'https://example.org/page' }],
    reviewers: Object.fromEntries(REVIEWER_ROSTER.slice(0, 5).map((r) => [r, key.map((k) => ({ item_id: k.item_id, answer: 'A', verdict: 'pass' }))])),
  };
};
const tagged = { concept: 'sample concept', thinking_level: 'apply', technique: 'flashcards' };

describe('content tags in the batch format', () => {
  it('takes its allowed values from the engine lists', () => {
    expect(TAG_COLUMNS).toEqual(['concept', 'thinking_level', 'technique']);
    for (const level of THINKING_LEVELS) expect(checkBatch(batchOf([base(1, { ...tagged, thinking_level: level })])).passed).toHaveLength(1);
    for (const technique of TECHNIQUES) expect(checkBatch(batchOf([base(1, { ...tagged, technique })])).passed).toHaveLength(1);
  });

  it('passes valid tags with no warning', () => {
    const result = checkBatch(batchOf([base(1, tagged)]));
    expect(result.passed).toHaveLength(1);
    expect(result.warnings.filter((w) => w.includes('adaptive path'))).toEqual([]);
  });

  it('rejects an unknown level with the row number and the allowed values', () => {
    const result = checkBatch(batchOf([base(1, tagged), base(2, { ...tagged, thinking_level: 'memorize' })]));
    expect(result.passed.map((r) => r.item_id)).toEqual(['q1']);
    const reasons = result.failed.find((r) => r.item_id === 'q2')!.reasons.join(' ');
    expect(reasons).toContain('row 3');
    expect(reasons).toContain('"memorize"');
    expect(reasons).toContain(THINKING_LEVELS.join(', '));
  });

  it('rejects an unknown technique with the row number and the allowed values', () => {
    const reasons = checkBatch(batchOf([base(1, { ...tagged, technique: 'cramming' })])).failed[0]!.reasons.join(' ');
    expect(reasons).toContain('row 2');
    expect(reasons).toContain(TECHNIQUES.join(', '));
  });

  it('warns, without failing, when a tag is missing', () => {
    const result = checkBatch(batchOf([base(1, tagged), base(2, { ...tagged, technique: '', concept: '' })]));
    expect(result.passed).toHaveLength(2);
    const warning = result.warnings.find((w) => w.includes('q2'))!;
    expect(warning).toContain('row 3');
    expect(warning).toContain('concept, technique');
    expect(warning).toContain('cannot join the adaptive path until it is tagged');
    expect(result.warnings.some((w) => w.includes('q1'))).toBe(false);
  });

  it('checks a batch without the columns exactly as before', () => {
    const result = checkBatch(batchOf([base(1), base(2)]));
    expect(result.passed).toHaveLength(2);
    expect(result.failed).toEqual([]);
    expect(result.warnings.filter((w) => w.includes('adaptive path'))).toEqual([]);
  });
});

describe('importer and content tags', () => {
  const itemColumns = [...ITEM_COLUMNS, 'rationale_a', 'rationale_b', 'rationale_c', 'rationale_d', ...TAG_COLUMNS];
  const run = (items: CsvRow[]) => {
    const input = batchOf(items);
    const files: BatchFiles = {
      itemsCsv: toCsv(itemColumns, items), keyCsv: toCsv(KEY_COLUMNS, input.key),
      recheck: { reviewers: input.reviewers, facts: input.facts, sources: input.sources },
    };
    return parsePassed(passedCsv(checkBatch(input), input), files);
  };

  it('carries the three tags through unchanged', () => {
    const result = run([base(1, tagged)]);
    expect(result.problems).toEqual([]);
    expect(result.items[0]).toMatchObject({ concept: 'sample concept', thinkingLevel: 'apply', technique: 'flashcards' });
  });

  it('leaves the tags off an item that has none', () => {
    const item = run([base(1)]).items[0]!;
    expect(item).not.toHaveProperty('concept');
    expect(item).not.toHaveProperty('thinkingLevel');
    expect(item).not.toHaveProperty('technique');
  });
});

describe('lesson_id in the batch format', () => {
  const lessonIds = ['U03-T02-L01', 'U03-T02-L02'];
  const withMap = (items: CsvRow[]): BatchInput => ({ ...batchOf(items), lessonIds });

  it('passes a lesson_id that is in the curriculum map', () => {
    const result = checkBatch(withMap([base(1, { lesson_id: 'U03-T02-L01' })]));
    expect(result.passed).toHaveLength(1);
    expect(result.warnings.filter((w) => w.includes('lesson_id'))).toEqual([]);
  });

  it('rejects an unknown id with the row number, the bad id and the closest valid id', () => {
    const result = checkBatch(withMap([base(1, { lesson_id: 'U03-T02-L01' }), base(2, { lesson_id: 'U03-T02-L03' })]));
    expect(result.passed.map((r) => r.item_id)).toEqual(['q1']);
    const reasons = result.failed.find((r) => r.item_id === 'q2')!.reasons.join(' ');
    expect(reasons).toContain('row 3');
    expect(reasons).toContain('"U03-T02-L03" is not in the curriculum map');
    expect(reasons).toContain('did you mean U03-T02-L0');
  });

  it('warns, without failing, when lesson_id is blank', () => {
    const result = checkBatch(withMap([base(1, { lesson_id: 'U03-T02-L01' }), base(2, { lesson_id: '' })]));
    expect(result.passed).toHaveLength(2);
    const warning = result.warnings.find((w) => w.includes('q2'))!;
    expect(warning).toContain('row 3');
    expect(warning).toContain('cannot join the adaptive path until it is tied to a lesson');
    expect(result.warnings.some((w) => w.includes('q1'))).toBe(false);
  });

  it('changes nothing for a batch without the column', () => {
    const result = checkBatch(withMap([base(1), base(2)]));
    expect(result.passed).toHaveLength(2);
    expect(result.warnings.filter((w) => w.includes('lesson_id'))).toEqual([]);
  });

  it('is carried by the importer unchanged', () => {
    const items = [base(1, { lesson_id: 'U03-T02-L01' }), base(2)];
    const input = withMap(items);
    const files: BatchFiles = {
      itemsCsv: toCsv([...ITEM_COLUMNS, 'rationale_a', 'rationale_b', 'rationale_c', 'rationale_d', 'lesson_id'], items),
      keyCsv: toCsv(KEY_COLUMNS, input.key),
      recheck: { reviewers: input.reviewers, facts: input.facts, sources: input.sources, lessonIds },
    };
    const parsed = parsePassed(passedCsv(checkBatch(input), input), files);
    expect(parsed.problems).toEqual([]);
    expect(parsed.items[0]).toMatchObject({ lessonId: 'U03-T02-L01' });
    expect(parsed.items[1]).not.toHaveProperty('lessonId');
  });

  it('knows every id in the real med-surg map', async () => {
    const { loadLessonIds } = await import('../../scripts/check_batch');
    const ids = loadLessonIds();
    expect(ids.length).toBeGreaterThan(0);
    expect(ids).toContain('U00-T01-L01');
  });
});
