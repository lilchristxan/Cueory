import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseCurriculumV4, toMapUnits, BLOCK_COLUMNS, OBJECTIVE_COLUMNS } from '../../src/lessons/curriculum-v4';
import { parseRows } from '../../scripts/check-batch/csv';
import { courseGuide } from '../../src/islands/adaptive-learning/course-guide';
import { calendarDay, dayNumber } from '../../src/islands/adaptive-learning/calendar';

const blocksCsv = readFileSync('content/curriculum/blocks-v4.csv', 'utf8');
const objectivesCsv = readFileSync('content/curriculum/objectives-pilot-v4.csv', 'utf8');
const real = parseCurriculumV4(blocksCsv, objectivesCsv);
const allBlocks = real.modules.flatMap(m => m.blocks);

describe('curriculum draft 4, real files', () => {
  it('has Med-Surg I modules M00 to M17 in order and no problems', () => {
    expect(real.modules.map(m => m.id)).toEqual(Array.from({ length: 18 }, (_, i) => `M${String(i).padStart(2, '0')}`));
    expect(real.problems).toEqual([]);
  });
  it('keeps every non-retired Med-Surg I row, with unique ids', () => {
    const [header, ...rows] = parseRows(blocksCsv);
    const col = (name: string) => header!.indexOf(name);
    const expected = rows.filter(r => r[col('course')] === 'Med-Surg I' && r[col('retired')] !== 'True');
    expect(allBlocks.length).toBe(expected.length);
    expect(new Set(allBlocks.map(b => b.id)).size).toBe(allBlocks.length);
    expect(allBlocks.map(b => b.id)).toEqual(expected.map(r => r[col('block_id')]));
  });
  it('maps every objective to a live block', () => {
    const objectiveRows = parseRows(objectivesCsv).length - 1;
    const live = new Set(allBlocks.map(b => b.id));
    const objectives = allBlocks.flatMap(b => b.objectives.map(o => ({ o, b })));
    expect(objectives.length).toBe(objectiveRows);
    for (const { o, b } of objectives) { expect(live.has(b.id)).toBe(true); expect(o.id.startsWith(b.id)).toBe(true); }
  });
  it('feeds the course guide and recommends M00-L01 first', () => {
    const units = toMapUnits(real.modules);
    const open = new Set(units.flatMap(u => u.topics.flatMap(t => t.lessons.map(l => l.lesson_id))));
    const day = dayNumber('2028-01-01');
    const guide = courseGuide(units, open, new Map(), { day: calendarDay(day), now: (day + 0.5) * 86_400_000 });
    expect(guide.units.length).toBe(18);
    expect(guide.recommended?.lesson).toBe('M00-L01');
    expect(guide.recommended?.kind).toBe('start');
  });
  it('leaves pointer rows out of the map unless asked', () => {
    const pointers = allBlocks.filter(b => b.pointer).map(b => b.id);
    const ids = (includePointers: boolean) => toMapUnits(real.modules, { includePointers }).flatMap(u => u.topics[0]!.lessons.map(l => l.lesson_id));
    for (const id of pointers) { expect(ids(false)).not.toContain(id); expect(ids(true)).toContain(id); }
  });
});

describe('curriculum draft 4, data problems', () => {
  const b = (rows: string[]) => [BLOCK_COLUMNS.join(','), ...rows].join('\n');
  const o = (rows: string[]) => [OBJECTIVE_COLUMNS.join(','), ...rows].join('\n');
  const blk = (course: string, mod: string, id: string, title = 't', retired = 'False', modTitle = 'm') =>
    `Med-Surg,${course},${mod},${modTitle},${id},${title},scope,,1,${retired},False`;
  const obj = (id: string, block: string) => `${id},1,do a thing,${block},,,lower,1,`;
  const messages = (r: ReturnType<typeof parseCurriculumV4>) => r.problems.map(p => p.message).join('|');

  it('reports a missing id', () => {
    expect(messages(parseCurriculumV4(b([blk('Med-Surg I', 'M01', '')]), o([])))).toMatch(/block_id is missing/);
  });
  it('reports duplicate block ids and keeps the first', () => {
    const r = parseCurriculumV4(b([blk('Med-Surg I', 'M01', 'M01-L01'), blk('Med-Surg I', 'M01', 'M01-L01')]), o([]));
    expect(messages(r)).toMatch(/Duplicate block_id M01-L01/);
    expect(r.modules[0]!.blocks).toHaveLength(1);
  });
  it('reports objectives at unknown or retired blocks', () => {
    const r = parseCurriculumV4(b([blk('Med-Surg I', 'M01', 'M01-L01'), blk('Med-Surg I', 'M01', 'M01-L02', 't', 'True')]),
      o([obj('M01-L09-O01', 'M01-L09'), obj('M01-L02-O01', 'M01-L02')]));
    expect(messages(r)).toMatch(/unknown block M01-L09/);
    expect(messages(r)).toMatch(/retired block M01-L02/);
  });
  it('reports a module mismatch and objectives from another course', () => {
    const r = parseCurriculumV4(b([blk('Med-Surg I', 'M02', 'M01-L01'), blk('Med-Surg II', 'M18', 'M18-L01')]), o([obj('M18-L01-O01', 'M18-L01')]));
    expect(messages(r)).toMatch(/mismatch/);
    expect(messages(r)).toMatch(/another course/);
  });
  it('reports a bad header and bad CSV without throwing', () => {
    expect(parseCurriculumV4('nope', o([])).problems[0]!.message).toMatch(/exact header/);
    expect(() => parseCurriculumV4('"open', undefined as unknown as string)).not.toThrow();
  });
});
