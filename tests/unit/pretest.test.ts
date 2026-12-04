import { describe, expect, it } from 'vitest';
import {
  applyPretest, firstGapLesson, MASTERY_MIN_ASKED, PRETEST_MAX_QUESTIONS, PRETEST_PER_LESSON, pretestStatus,
  savedStatuses, scorePretest, selectPretest, splitResults,
} from '../../src/islands/adaptive-learning/pretest';
import { emptyAdaptive, parseAdaptive, readAdaptive, recordAdaptiveEvent, saveAdaptive, type AdaptiveEvent } from '../../src/scripts/adaptivestore';
import type { KeyValueStorage } from '../../src/scripts/storage';

// Invented, labeled non-clinical ids. No question-bank data.
const pool = (lesson: string, count: number) => ({ lesson, questionIds: Array.from({ length: count }, (_, i) => `${lesson}-q${i + 1}`) });
const seeded = (seed = 1) => () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
const memory = (): KeyValueStorage & { data: Record<string, string> } => {
  const data: Record<string, string> = {};
  return { data, getItem: k => data[k] ?? null, setItem: (k, v) => void (data[k] = v), removeItem: k => void delete data[k] };
};

describe('defaults', () => {
  it('are 2 per lesson, 20 at most, and 2 asked to count as mastery', () => {
    expect([PRETEST_PER_LESSON, PRETEST_MAX_QUESTIONS, MASTERY_MIN_ASKED]).toEqual([2, 20, 2]);
  });
});

describe('pretestStatus', () => {
  it('is mastered only when every question was right and at least 2 were asked', () => {
    expect(pretestStatus(2, 2)).toBe('mastered');
    expect(pretestStatus(3, 3)).toBe('mastered');
    expect(pretestStatus(2, 1)).toBe('gap');
    expect(pretestStatus(2, 0)).toBe('gap');
    expect(pretestStatus(3, 2)).toBe('gap');
  });
  it('is not-tested with too little evidence, and for impossible counts', () => {
    expect(pretestStatus(0, 0)).toBe('not-tested');
    expect(pretestStatus(1, 1)).toBe('not-tested');
    expect(pretestStatus(2, 3)).toBe('not-tested');
    expect(pretestStatus(2, -1)).toBe('not-tested');
    expect(pretestStatus(2.5, 2)).toBe('not-tested');
    expect(pretestStatus(Number.NaN, 1)).toBe('not-tested');
  });
});

describe('selectPretest', () => {
  it('draws 2 per lesson in unit order from the lesson\'s own questions', () => {
    const draws = selectPretest([pool('m01-l01', 5), pool('m01-l02', 4), pool('m01-l03', 2)], seeded());
    expect(draws.map(d => d.lesson)).toEqual(['m01-l01', 'm01-l02', 'm01-l03']);
    for (const draw of draws) {
      expect(draw.questionIds).toHaveLength(2);
      expect(new Set(draw.questionIds).size).toBe(2);
      for (const id of draw.questionIds) expect(id.startsWith(draw.lesson)).toBe(true);
    }
  });
  it('skips a lesson with fewer than 2 questions and one with none', () => {
    const draws = selectPretest([pool('m01-l01', 1), pool('m01-l02', 0), pool('m01-l03', 3)], seeded());
    expect(draws.map(d => d.lesson)).toEqual(['m01-l03']);
  });
  it('never asks more than the cap, and every lesson asked gets its full pair', () => {
    const many = Array.from({ length: 15 }, (_, i) => pool(`m09-l${String(i + 1).padStart(2, '0')}`, 6));
    const draws = selectPretest(many, seeded());
    expect(draws.flatMap(d => d.questionIds)).toHaveLength(20);
    expect(draws).toHaveLength(10);
    expect(draws.every(d => d.questionIds.length === 2)).toBe(true);
    expect(selectPretest(many, seeded(), 2, 7).flatMap(d => d.questionIds)).toHaveLength(6);
  });
  it('can draw more per lesson when asked, never beyond what the lesson has', () => {
    const draws = selectPretest([pool('m01-l01', 3), pool('m01-l02', 9)], seeded(), 4);
    expect(draws.map(d => d.questionIds.length)).toEqual([3, 4]);
  });
  it('ignores a repeated lesson and repeated question ids', () => {
    const draws = selectPretest([{ lesson: 'a', questionIds: ['x', 'x'] }, pool('a', 5), pool('b', 2)], seeded());
    expect(draws.map(d => d.lesson)).toEqual(['b']);
  });
  it('is random but only through the supplied function, and never changes its input', () => {
    const input = [pool('m01-l01', 8)];
    const copy = JSON.stringify(input);
    const first = selectPretest(input, seeded(1))[0]!.questionIds;
    const same = selectPretest(input, seeded(1))[0]!.questionIds;
    const other = new Set(Array.from({ length: 30 }, (_, i) => selectPretest(input, seeded(i + 2))[0]!.questionIds.join()));
    expect(same).toEqual(first);
    expect(other.size).toBeGreaterThan(3);
    expect(JSON.stringify(input)).toBe(copy);
    expect(selectPretest(input, () => Number.NaN)[0]!.questionIds).toHaveLength(2);
  });
});

describe('scorePretest and splitResults', () => {
  const lessons = ['l1', 'l2', 'l3', 'l4'];
  const draws = [{ lesson: 'l1', questionIds: ['a', 'b'] }, { lesson: 'l2', questionIds: ['c', 'd'] }, { lesson: 'l3', questionIds: ['e'] }];
  it('marks all-right lessons mastered, others gap, thin or undrawn lessons not-tested', () => {
    const results = scorePretest(lessons, draws, new Set(['a', 'b', 'c', 'e']));
    expect(results).toEqual([
      { lesson: 'l1', asked: 2, right: 2, status: 'mastered' },
      { lesson: 'l2', asked: 2, right: 1, status: 'gap' },
      { lesson: 'l3', asked: 1, right: 1, status: 'not-tested' },
      { lesson: 'l4', asked: 0, right: 0, status: 'not-tested' },
    ]);
    const { skip, start } = splitResults(results);
    expect(skip.map(r => r.lesson)).toEqual(['l1']);
    expect(start.map(r => r.lesson)).toEqual(['l2', 'l3', 'l4']);
  });
  it('ignores right ids that were never drawn', () => {
    expect(scorePretest(['l1'], [draws[0]!], new Set(['zzz'])) [0]!.right).toBe(0);
  });
});

describe('saving and reading the result', () => {
  const lessonIds = ['m01-l01', 'm01-l02', 'm01-l03'];
  const results = [
    { lesson: 'm01-l01', asked: 2, right: 2, status: 'mastered' as const },
    { lesson: 'm01-l02', asked: 2, right: 0, status: 'gap' as const },
    { lesson: 'm01-l03', asked: 0, right: 0, status: 'not-tested' as const },
  ];
  it('keeps counts only for lessons that were asked', () => {
    const record = applyPretest(emptyAdaptive(), lessonIds, results, '2026-12-03');
    expect(record.pretests).toEqual([
      { lesson: 'm01-l01', asked: 2, right: 2, day: '2026-12-03' },
      { lesson: 'm01-l02', asked: 2, right: 0, day: '2026-12-03' },
    ]);
  });
  it('a retake replaces that unit\'s rows and leaves other units and answered events alone', () => {
    const event: AdaptiveEvent = { course: 'med-surg', module: 'm02', lesson: 'm02-l01', concept: 'm02-l01', level: 'apply', item: 'item-1', correct: true, day: '2026-12-01', at: Date.UTC(2026, 11, 1) };
    const other = { lesson: 'm02-l01', asked: 2, right: 1, day: '2026-12-01' };
    const first = applyPretest({ version: 1, events: [event], pretests: [other] }, lessonIds, results, '2026-12-02');
    const retake = applyPretest(first, lessonIds, [{ lesson: 'm01-l01', asked: 2, right: 1, status: 'gap' }], '2026-12-03');
    expect(retake.events).toEqual([event]);
    expect(retake.pretests).toEqual([other, { lesson: 'm01-l01', asked: 2, right: 1, day: '2026-12-03' }]);
  });
  it('round-trips through device storage, survives a later answered question, and is cleared with the key', () => {
    const storage = memory();
    const record = applyPretest(readAdaptive(storage), lessonIds, results, '2026-12-03');
    expect(saveAdaptive(storage, record)).toBe(true);
    const event: AdaptiveEvent = { course: 'med-surg', module: 'm01', lesson: 'm01-l01', concept: 'm01-l01', level: 'apply', item: 'item-9', correct: true, day: '2026-12-03', at: Date.UTC(2026, 11, 3) };
    recordAdaptiveEvent(storage, event);
    const read = readAdaptive(storage);
    expect(read.events).toHaveLength(1);
    const statuses = savedStatuses(read, lessonIds);
    expect([...statuses]).toEqual([['m01-l01', 'mastered'], ['m01-l02', 'gap']]);
    expect(firstGapLesson(lessonIds, statuses)).toBe('m01-l02');
  });
  it('an empty result removes the saved record when nothing else is kept', () => {
    const storage = memory();
    saveAdaptive(storage, applyPretest(emptyAdaptive(), lessonIds, results, '2026-12-03'));
    expect(Object.keys(storage.data)).toHaveLength(1);
    saveAdaptive(storage, applyPretest(readAdaptive(storage), lessonIds, [], '2026-12-03'));
    expect(storage.data).toEqual({});
  });
  it('drops malformed rows when reading, and keeps one row per lesson', () => {
    const text = JSON.stringify({ version: 1, events: [], pretests: [
      { lesson: 'm01-l01', asked: 2, right: 3, day: '2026-12-03' },
      { lesson: 'M01-L01', asked: 2, right: 2, day: '2026-12-03' },
      { lesson: 'm01-l01', asked: 0, right: 0, day: '2026-12-03' },
      { lesson: 'm01-l01', asked: 2, right: 1, day: '2026-02-31' },
      { lesson: 'm01-l02', asked: 2, right: 2, day: '2026-12-03', extra: 'x' },
      { lesson: 'm01-l02', asked: 2, right: 1, day: '2026-12-03' },
      'nope', null,
    ] });
    expect(parseAdaptive(text).pretests).toEqual([{ lesson: 'm01-l02', asked: 2, right: 1, day: '2026-12-03' }]);
    expect(parseAdaptive(JSON.stringify({ version: 1, events: [], pretests: 'x' }))).toEqual(emptyAdaptive());
  });
  it('firstGapLesson is undefined when nothing is a gap', () => {
    expect(firstGapLesson(lessonIds, new Map([['m01-l01', 'mastered']]))).toBeUndefined();
  });
});
