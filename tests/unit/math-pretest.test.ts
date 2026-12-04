import { describe, expect, it } from 'vitest';
import { parseRows } from '../../scripts/check-batch/csv';
import { exportCsv } from '../../src/islands/exportdata';
import { lessonHref, lessonUsedUp, PRACTICE_LESSON, startedLessons } from '../../src/math/adaptive';
import { RECORDED_ACTIVITIES } from '../../src/math/adaptive-items';
import { courseUnits } from '../../src/math/course-units';
import { courseMastery, upNext } from '../../src/math/mastery';
import {
  isPretestActivity, isSampleItem, nextGap, OWN_DONT_KNOW, pretestKicker, usedSampleItems, PRETEST_MAX, pretestActivity, pretestEvents, pretestResult, samplePretest, savePretest, skillStatus,
  type PretestAnswer, type PretestUnit,
} from '../../src/math/pretest';
import { pretestItems, pretestQuestions } from '../../src/math/pretest-build';
import { ADAPTIVE_STORAGE_KEY, emptyAdaptive, parseAdaptive, readAdaptive, type AdaptiveEvent, type AdaptiveRecord } from '../../src/scripts/adaptivestore';
import type { KeyValueStorage } from '../../src/scripts/storage';
import samples from '../../content/samples/math-practice.json';
import course from '../../content/samples/math-course/course.json';

const unit = (id: string, lesson: string, activities: string[]): PretestUnit => ({
  id, number: '01', name: id, lesson,
  skills: activities.map((activity) => ({ activity, label: activity, href: `/learn/math/${id}/practice/${activity}` })),
});
const ITEMS = { quiz: 'sample-quiz-1', 'step-builder': 'sample-step-1', 'is-this-safe': 'sample-safe-1', pump: 'sample-pump-1' };
const real = courseUnits(course.modules as never, samples as never, PRACTICE_LESSON, RECORDED_ACTIVITIES, course.tiles.map((tile) => tile.activity ?? ''));

const memoryStorage = (): KeyValueStorage & { data: Record<string, string> } => {
  const data: Record<string, string> = {};
  return { data, getItem: (k) => data[k] ?? null, setItem: (k, v) => void (data[k] = v), removeItem: (k) => void delete data[k] };
};
// Well in the past, so nothing the tests date after it counts as a future-dated answer.
const NOW = new Date(2026, 10, 20, 12, 0, 0);
const record = (events: AdaptiveEvent[]): AdaptiveRecord => ({ version: 1, events });
const test = (u: PretestUnit, skill: number, correct: boolean) => ({ question: { unit: 0, skill, module: u.id, activity: u.skills[skill]!.activity, item: ITEMS[u.skills[skill]!.activity as keyof typeof ITEMS] }, correct });
const practice = (lesson: string, activity: string, correct: boolean, at: number, item = 'sample-quiz-1'): AdaptiveEvent => ({
  course: 'med-math', module: lesson.split('-')[0]!, lesson, concept: lesson, level: 'apply', item, activity, correct, day: new Date(at).toISOString().slice(0, 10), at,
});

describe('samplePretest', () => {
  const units = [unit('oral-meds', 'mm2-l01', ['step-builder', 'pump', 'quiz']), unit('iv', 'mm3-l01', ['quiz', 'is-this-safe'])];

  it('asks one question per unit first, each unit starting at a different skill, in course order', () => {
    const picks = samplePretest(units, ITEMS, 2);
    expect(picks.map((p) => [p.module, p.activity])).toEqual([['oral-meds', 'step-builder'], ['iv', 'is-this-safe']]);
  });

  it('adds a second round of skills up to the limit and never repeats a skill', () => {
    const picks = samplePretest(units, ITEMS, 4);
    expect(picks).toHaveLength(4);
    expect(new Set(picks.map((p) => `${p.module}|${p.activity}`)).size).toBe(4);
    const all = samplePretest(units, ITEMS, 99);
    expect(all).toHaveLength(5);
    expect(all.map((p) => p.unit)).toEqual([0, 0, 0, 1, 1]);
  });

  it('is the same every time and carries the existing item id of each skill', () => {
    expect(samplePretest(units, ITEMS)).toEqual(samplePretest(units, ITEMS));
    for (const pick of samplePretest(units, ITEMS)) expect(pick.item).toBe(ITEMS[pick.activity as keyof typeof ITEMS]);
  });

  it('leaves out a skill with no item, and a unit with no testable skill, instead of inventing one', () => {
    const picks = samplePretest([unit('a', 'l-a', ['quiz', 'step-builder']), unit('b', 'l-b', ['pump'])], { quiz: 'q-1' }, 99);
    expect(picks.map((p) => [p.module, p.activity])).toEqual([['a', 'quiz']]);
    expect(samplePretest(units, {})).toEqual([]);
    expect(samplePretest([], ITEMS)).toEqual([]);
  });

  it('never asks more than the limit, and the default limit is 12', () => {
    expect(PRETEST_MAX).toBe(12);
    expect(samplePretest(units, ITEMS, 0)).toEqual([]);
    expect(samplePretest(real, pretestItems()).length).toBeLessThanOrEqual(PRETEST_MAX);
  });

  it("covers every unit of today's sample course with the sample items", () => {
    const picks = pretestQuestions(real);
    expect(real).toHaveLength(10);
    expect(new Set(picks.map((p) => p.module)).size).toBe(10);
    expect(picks).toHaveLength(12);
    // Today there is one sample item per practice activity, so it is those ids that are asked, and no others.
    const ids = new Set(Object.values(pretestItems()));
    for (const pick of picks) expect(ids.has(pick.item)).toBe(true);
    for (const pick of picks) expect(RECORDED_ACTIVITIES).toContain(pick.activity);
  });
});

describe('pretestEvents and saving', () => {
  const u = unit('oral-meds', 'mm2-l01', ['quiz', 'step-builder']);
  const answers: PretestAnswer[] = [{ ...test(u, 0, true), options: 4 }, test(u, 1, false)];

  it('marks each answer with the pretest activity and item so it is never practice, on the same lesson as the skill', () => {
    const events = pretestEvents(answers, NOW);
    expect(events).toHaveLength(2);
    expect(events.map((e) => e.activity)).toEqual(['pretest-quiz', 'pretest-step-builder']);
    expect(events.map((e) => e.item)).toEqual(['pretest-sample-quiz-1', 'pretest-sample-step-1']);
    expect(events.every((e) => e.course === 'med-math' && e.lesson === 'mm2-l01')).toBe(true);
    expect(events.map((e) => e.correct)).toEqual([true, false]);
    expect(events[0]!.options).toBe(4);
    expect(events[1]!.at).toBeGreaterThan(events[0]!.at);
    expect(events.every((e) => isPretestActivity(e.activity))).toBe(true);
  });

  it('drops an answer for a page with no map lesson, never guessing one', () => {
    const lost = pretestEvents([{ question: { unit: 0, skill: 0, module: 'no-such-unit', activity: 'quiz', item: 'sample-quiz-1' }, correct: true }], NOW);
    expect(lost).toEqual([]);
  });

  it('saves through the existing store under the existing key only, and reads back', () => {
    const storage = memoryStorage();
    const { record: saved, saved: ok } = savePretest(storage, emptyAdaptive(), pretestEvents(answers, NOW));
    expect(ok).toBe(true);
    expect(Object.keys(storage.data)).toEqual([ADAPTIVE_STORAGE_KEY]);
    expect(readAdaptive(storage)).toEqual(saved);
    expect(parseAdaptive(storage.data[ADAPTIVE_STORAGE_KEY]!).events).toHaveLength(2);
    // Only the fields the store already has.
    for (const event of readAdaptive(storage).events) expect(Object.keys(event).sort()).toEqual(['activity', 'at', 'concept', 'correct', 'course', 'day', 'item', 'lesson', 'level', 'module', 'options', 'technique'].filter((k) => k in event).sort());
  });

  it('still returns the record to show when the browser will not keep it', () => {
    const { record: shown, saved } = savePretest(undefined, emptyAdaptive(), pretestEvents(answers, NOW));
    expect(saved).toBe(false);
    expect(shown.events).toHaveLength(2);
  });
});

describe('skillStatus: known, gap, not tested', () => {
  const u = unit('oral-meds', 'mm2-l01', ['quiz', 'step-builder', 'pump']);
  const events = pretestEvents([test(u, 0, true), test(u, 1, false)], NOW);
  const rec = record(events);

  it('is known for a right pre-test answer, a gap for a wrong or skipped one, and not tested for none', () => {
    expect(skillStatus(rec, 'mm2-l01', 'quiz')).toBe('known');
    expect(skillStatus(rec, 'mm2-l01', 'step-builder')).toBe('gap');
    expect(skillStatus(rec, 'mm2-l01', 'pump')).toBe('not-tested');
    expect(skillStatus(emptyAdaptive(), 'mm2-l01', 'quiz')).toBe('not-tested');
  });

  it('uses the newest pre-test answer, so a retake replaces the last result', () => {
    const retake = pretestEvents([test(u, 0, false), test(u, 1, true)], new Date(NOW.getTime() + 86_400_000));
    const both = record([...events, ...retake]);
    expect(skillStatus(both, 'mm2-l01', 'quiz')).toBe('gap');
    expect(skillStatus(both, 'mm2-l01', 'step-builder')).toBe('known');
  });

  it('reads one lesson only', () => {
    expect(skillStatus(rec, 'mm1-l01', 'quiz')).toBe('not-tested');
  });

  it('takes back "known" when a practice answer given after it is wrong, and keeps it when that answer is right', () => {
    const after = events[0]!.at + 1000;
    expect(skillStatus(record([...events, practice('mm2-l01', 'quiz', false, after)]), 'mm2-l01', 'quiz')).toBe('gap');
    expect(skillStatus(record([...events, practice('mm2-l01', 'quiz', true, after)]), 'mm2-l01', 'quiz')).toBe('known');
    // A practice answer from before the pre-test changes nothing.
    expect(skillStatus(record([...events, practice('mm2-l01', 'quiz', false, events[0]!.at - 5000)]), 'mm2-l01', 'quiz')).toBe('known');
  });

  it('ignores another course', () => {
    const other = events.map((e) => ({ ...e, course: 'med-surg' }));
    expect(skillStatus(record(other), 'mm2-l01', 'quiz')).toBe('not-tested');
  });
});

describe('pretestResult and nextGap', () => {
  const units = [unit('math-refresh', 'mm1-l02', ['quiz', 'step-builder']), unit('oral-meds', 'mm2-l01', ['quiz', 'step-builder'])];
  const events = pretestEvents([
    { question: { unit: 0, skill: 0, module: 'math-refresh', activity: 'quiz', item: 'sample-quiz-1' }, correct: true },
    { question: { unit: 1, skill: 0, module: 'oral-meds', activity: 'quiz', item: 'sample-quiz-1' }, correct: false },
    { question: { unit: 1, skill: 1, module: 'oral-meds', activity: 'step-builder', item: 'sample-step-1' }, correct: false },
  ], NOW);

  it('lists every skill of every unit with its status and counts them', () => {
    const result = pretestResult(units, record(events));
    expect(result.taken).toBe(true);
    expect([result.known, result.gaps]).toEqual([1, 2]);
    expect(result.units.map((u) => u.skills.map((s) => s.status))).toEqual([['known', 'not-tested'], ['gap', 'gap']]);
  });

  it('is not taken, with nothing known or gap, before any pre-test', () => {
    const result = pretestResult(units, emptyAdaptive());
    expect(result).toMatchObject({ taken: false, known: 0, gaps: 0 });
    expect(nextGap(units, emptyAdaptive())).toBeNull();
  });

  it('points at the first gap in course order, as a start while it is not started', () => {
    expect(nextGap(units, record(events))).toEqual({ unit: 1, skill: 0, mode: 'start' });
  });

  it('continues a gap that has been tried, and moves on to the next gap once it is proficient', () => {
    const at = events[2]!.at + 10_000;
    const tried = record([...events, practice('mm2-l01', 'quiz', false, at)]);
    expect(nextGap(units, tried)).toEqual({ unit: 1, skill: 0, mode: 'continue' });
    const worked = record([...events, practice('mm2-l01', 'quiz', true, at, 'q-1'), practice('mm2-l01', 'quiz', true, at + 1, 'q-2'), practice('mm2-l01', 'quiz', true, at + 2, 'q-3')]);
    expect(nextGap(units, worked)).toEqual({ unit: 1, skill: 1, mode: 'start' });
  });
});

describe('a pre-test never changes what practice measures', () => {
  const units = real;
  const answers: PretestAnswer[] = pretestQuestions(real).map((question) => ({ question, correct: true }));
  const rec = record(pretestEvents(answers, NOW));

  it('leaves every mastery level, the course percent and Up next exactly as with no answers', () => {
    expect(rec.events.length).toBe(12);
    const after = courseMastery(units, rec);
    const before = courseMastery(units, emptyAdaptive());
    expect(after).toEqual(before);
    expect(after.percent).toBe(0);
    expect(after.units.flatMap((u) => u.levels).every((level) => level === 'not-started')).toBe(true);
    expect(upNext(after)).toEqual(upNext(before));
  });

  it("stays out of the adaptive engine's started lessons", () => {
    expect(startedLessons(rec).size).toBe(0);
    expect(startedLessons(record([...rec.events, practice('mm2-l01', 'quiz', true, NOW.getTime())])).size).toBe(1);
  });

  it('keeps the pre-test activity names apart from the practice ones', () => {
    expect(pretestActivity('quiz')).toBe('pretest-quiz');
    expect(isPretestActivity('pretest-quiz')).toBe(true);
    for (const activity of RECORDED_ACTIVITIES) expect(isPretestActivity(activity)).toBe(false);
    expect(isPretestActivity(undefined)).toBe(false);
  });
});

describe('sample items are labeled as samples, from the data', () => {
  it('knows a shared sample item by its id, and a real item is not one', () => {
    expect(isSampleItem('sample-quiz-1')).toBe(true);
    expect(isSampleItem('mm2-l01-item-07')).toBe(false);
  });
  it('shows "Sample question" with no unit name for a sample item, and the unit name for a real item', () => {
    expect(pretestKicker('sample-quiz-1', 'oral meds')).toBe('Pre-test · Sample question');
    expect(pretestKicker('mm2-l01-item-07', 'oral meds')).toBe('Pre-test · oral meds');
  });
  it('says the results are a preview only when a sample item was answered', () => {
    const u = unit('oral-meds', 'mm2-l01', ['quiz']);
    expect(usedSampleItems(record(pretestEvents([test(u, 0, true)], NOW)))).toBe(true);
    const real = pretestEvents([{ question: { unit: 0, skill: 0, module: 'oral-meds', activity: 'quiz', item: 'mm2-l01-item-07' }, correct: true }], NOW);
    expect(usedSampleItems(record(real))).toBe(false);
    expect(usedSampleItems(emptyAdaptive())).toBe(false);
  });
  it('adds no second skip where the board has its own "Don\'t know?" button', () => {
    expect(OWN_DONT_KNOW).toContain('quiz');
    for (const activity of ['step-builder', 'pump', 'is-this-safe']) expect(OWN_DONT_KNOW).not.toContain(activity);
  });
});

describe('answers dated in the future are ignored', () => {
  const u = unit('oral-meds', 'mm2-l01', ['quiz']);
  const clock = NOW.getTime();
  const at = (events: AdaptiveEvent[], ms: number) => events.map((e) => ({ ...e, at: ms }));
  it('ignores a pre-test answer more than 5 minutes ahead, and keeps one inside the slack', () => {
    const right = pretestEvents([test(u, 0, true)], NOW);
    expect(skillStatus(record(at(right, clock + 6 * 60_000)), 'mm2-l01', 'quiz', clock)).toBe('not-tested');
    expect(skillStatus(record(at(right, clock + 4 * 60_000)), 'mm2-l01', 'quiz', clock)).toBe('known');
  });
  it('lets an older real answer stand when a newer one is future-dated', () => {
    const old = at(pretestEvents([test(u, 0, true)], NOW), clock - 1000);
    const future = at(pretestEvents([test(u, 0, false)], NOW), clock + 3_600_000);
    expect(skillStatus(record([...old, ...future]), 'mm2-l01', 'quiz', clock)).toBe('known');
  });
  it('does not let a future-dated wrong practice answer take back "known"', () => {
    const right = at(pretestEvents([test(u, 0, true)], NOW), clock - 1000);
    expect(skillStatus(record([...right, practice('mm2-l01', 'quiz', false, clock + 3_600_000)]), 'mm2-l01', 'quiz', clock)).toBe('known');
  });
});

describe('pre-test events beside the practice helpers and the data export', () => {
  const u = unit('oral-meds', 'mm2-l01', ['quiz', 'step-builder']);
  const pre = pretestEvents([test(u, 0, false), test(u, 1, false)], NOW);
  const items = { 'mm2-l01': ['quiz|sample-quiz-1', 'step-builder|sample-step-1'] };
  it('lessonHref ignores them: a lesson with only pre-test answers opens as if not started', () => {
    expect(lessonHref('mm2-l01', record(pre), items)).toBe(lessonHref('mm2-l01', emptyAdaptive(), items));
  });
  it('lessonHref still follows a practice miss when pre-test answers are there too', () => {
    const miss = practice('mm2-l01', 'quiz', false, NOW.getTime() + 1000);
    expect(lessonHref('mm2-l01', record([...pre, miss]), items)).toBe('/learn/math/oral-meds/practice/quiz');
  });
  it('lessonUsedUp does not count them, right or wrong', () => {
    const right = pretestEvents([test(u, 0, true), test(u, 1, true)], NOW);
    expect(lessonUsedUp('mm2-l01', record(right), items)).toBe(false);
    const done = [practice('mm2-l01', 'quiz', true, NOW.getTime() + 1, 'sample-quiz-1'), practice('mm2-l01', 'step-builder', true, NOW.getTime() + 2, 'sample-step-1')];
    expect(lessonUsedUp('mm2-l01', record([...pre, ...done]), items)).toBe(true);
  });
  it('the data export includes them in adaptive.csv with their marked activity and item', () => {
    const text = exportCsv({ adaptive: record(pre) }).find((entry) => entry.fileName === 'adaptive.csv')!.text;
    const rows = parseRows(text);
    expect(rows).toHaveLength(3);
    const head = rows[0]!;
    expect(rows.slice(1).map((r) => [r[head.indexOf('activity')], r[head.indexOf('item')]])).toEqual([
      ['pretest-quiz', 'pretest-sample-quiz-1'], ['pretest-step-builder', 'pretest-sample-step-1'],
    ]);
  });
});
