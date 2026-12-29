import { describe, expect, it } from 'vitest';
import { parseRows } from '../../scripts/check-batch/csv';
import { exportCsv } from '../../src/islands/exportdata';
import { lessonHref, lessonUsedUp, PRACTICE_LESSON, startedLessons } from '../../src/math/adaptive';
import { RECORDED_ACTIVITIES } from '../../src/math/adaptive-items';
import { courseUnits } from '../../src/math/course-units';
import { courseMastery, upNext } from '../../src/math/mastery';
import {
  isPretestActivity, isSampleItem, moduleScore, nextGap, OWN_DONT_KNOW, pretestKicker, usedSampleItems, PRETEST_PASS, PRETEST_PER_MODULE, pretestActivity, pretestEvents, pretestResult, samplePretest, savePretest, skillStatus,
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
const LISTS = Object.fromEntries(Object.entries(ITEMS).map(([activity, item]) => [activity, [item]]));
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
  /** `n` made-up items for each skill, named so every one is its own item. */
  const many = (n: number) => Object.fromEntries(['step-builder', 'pump', 'quiz', 'is-this-safe'].map((activity) => [activity, Array.from({ length: n }, (_, i) => `${activity}-${i + 1}`)]));

  it('asks 20 per module, 18 of them right to pass, and says so in the constants', () => {
    expect(PRETEST_PER_MODULE).toBe(20);
    expect(PRETEST_PASS).toBe(18);
    expect(PRETEST_PASS / PRETEST_PER_MODULE).toBe(0.9);
  });

  it('asks every item a module has when it has fewer than 20, never repeating or padding, in course order', () => {
    const picks = samplePretest(units, LISTS);
    expect(picks.map((p) => [p.module, p.activity])).toEqual([
      ['oral-meds', 'step-builder'], ['oral-meds', 'pump'], ['oral-meds', 'quiz'],
      ['iv', 'is-this-safe'], ['iv', 'quiz'],
    ]);
    for (const module of ['oral-meds', 'iv']) {
      const items = picks.filter((p) => p.module === module).map((p) => p.item);
      expect(new Set(items).size).toBe(items.length);
    }
  });

  it('starts each unit at a different skill so the kinds of question are mixed', () => {
    const two = [unit('a', 'l-a', ['quiz', 'step-builder']), unit('b', 'l-b', ['quiz', 'step-builder'])];
    expect(samplePretest(two, LISTS).map((p) => [p.module, p.activity])).toEqual([['a', 'quiz'], ['a', 'step-builder'], ['b', 'step-builder'], ['b', 'quiz']]);
  });

  it('takes one item of each skill in turn, then the next, and stops at exactly 20 per module', () => {
    const picks = samplePretest(units, many(12));
    expect(picks.filter((p) => p.module === 'oral-meds')).toHaveLength(20);
    expect(picks.filter((p) => p.module === 'iv')).toHaveLength(20);
    const oral = picks.filter((p) => p.module === 'oral-meds');
    // Three skills, seven rounds: every skill is asked about evenly (7, 7, 6).
    const perSkill = [0, 1, 2].map((skill) => oral.filter((p) => p.skill === skill).length).sort();
    expect(perSkill).toEqual([6, 7, 7]);
    expect(new Set(oral.map((p) => p.item)).size).toBe(20);
    // Course order, a module at a time.
    expect(picks.map((p) => p.unit)).toEqual([...picks.map((p) => p.unit)].sort());
  });

  it('is the same every time and carries the existing item id of each skill', () => {
    expect(samplePretest(units, LISTS)).toEqual(samplePretest(units, LISTS));
    for (const pick of samplePretest(units, LISTS)) expect(pick.item).toBe(ITEMS[pick.activity as keyof typeof ITEMS]);
  });

  it('leaves out a skill with no item, and a unit with no testable skill, instead of inventing one', () => {
    const picks = samplePretest([unit('a', 'l-a', ['quiz', 'step-builder']), unit('b', 'l-b', ['pump'])], { quiz: ['q-1'] });
    expect(picks.map((p) => [p.module, p.activity])).toEqual([['a', 'quiz']]);
    expect(samplePretest(units, {})).toEqual([]);
    expect(samplePretest([], LISTS)).toEqual([]);
  });

  it('never asks a module more than the limit', () => {
    expect(samplePretest(units, many(30), 0)).toEqual([]);
    expect(samplePretest(units, many(30), 5).filter((p) => p.module === 'iv')).toHaveLength(5);
  });

  it("covers every unit of today's sample course with the sample items, none of which reaches 20", () => {
    const picks = pretestQuestions(real);
    expect(real).toHaveLength(10);
    expect(new Set(picks.map((p) => p.module)).size).toBe(10);
    // Today there is one sample item per practice activity, so it is those ids that are asked, and no others.
    const ids = new Set(Object.values(pretestItems()).flat());
    for (const pick of picks) expect(ids.has(pick.item)).toBe(true);
    for (const pick of picks) expect(RECORDED_ACTIVITIES).toContain(pick.activity);
    for (const module of new Set(picks.map((p) => p.module))) expect(picks.filter((p) => p.module === module).length).toBeLessThan(PRETEST_PER_MODULE);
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

  it('lists every skill of every unit with its status and counts them, with no module passed or skippable', () => {
    const result = pretestResult(units, record(events));
    expect(result.taken).toBe(true);
    expect([result.passed, result.gaps, result.untested, result.short]).toEqual([0, 2, 1, 2]);
    expect(result.units.map((u) => u.skills.map((s) => s.status))).toEqual([['known', 'not-tested'], ['gap', 'gap']]);
    expect(result.units.map((u) => [u.score.asked, u.score.right, u.score.passed])).toEqual([[1, 1, false], [2, 0, false]]);
  });

  it('is not taken, with nothing passed or gap, before any pre-test', () => {
    const result = pretestResult(units, emptyAdaptive());
    expect(result).toMatchObject({ taken: false, passed: 0, gaps: 0, short: 0 });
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

describe('moduleScore: 18 of 20 completes a module, and only with a full set of questions', () => {
  const u = unit('oral-meds', 'mm2-l01', ['quiz']);
  /** A run of `total` questions of one module, `right` of them right, every one its own item. */
  const run = (total: number, right: number, at: Date = NOW, lesson = u) => pretestEvents(
    Array.from({ length: total }, (_, i) => ({ question: { unit: 0, skill: 0, module: lesson.id, activity: 'quiz', item: `item-${i + 1}` }, correct: i < right })), at);

  it('passes at 18 of 20 and at 20 of 20, and fails at 17 of 20', () => {
    expect(moduleScore(record(run(20, 18)), 'mm2-l01', NOW.getTime())).toEqual({ asked: 20, right: 18, full: true, passed: true });
    expect(moduleScore(record(run(20, 20)), 'mm2-l01', NOW.getTime())).toMatchObject({ right: 20, passed: true });
    expect(moduleScore(record(run(20, 17)), 'mm2-l01', NOW.getTime())).toEqual({ asked: 20, right: 17, full: true, passed: false });
    expect(moduleScore(record(run(20, 0)), 'mm2-l01', NOW.getTime())).toMatchObject({ right: 0, passed: false });
  });

  it('never passes a module that has fewer than 20 questions, even with every one right', () => {
    expect(moduleScore(record(run(19, 19)), 'mm2-l01', NOW.getTime())).toEqual({ asked: 19, right: 19, full: false, passed: false });
    expect(moduleScore(record(run(4, 4)), 'mm2-l01', NOW.getTime())).toMatchObject({ full: false, passed: false });
    expect(moduleScore(emptyAdaptive(), 'mm2-l01', NOW.getTime())).toEqual({ asked: 0, right: 0, full: false, passed: false });
  });

  it('counts a skipped question as wrong, so 18 right with 2 skipped still passes and 17 with 3 skipped does not', () => {
    const skipped = (right: number) => pretestEvents(Array.from({ length: 20 }, (_, i) => ({ question: { unit: 0, skill: 0, module: u.id, activity: 'quiz', item: `item-${i + 1}` }, correct: i < right })), NOW);
    expect(moduleScore(record(skipped(18)), 'mm2-l01', NOW.getTime()).passed).toBe(true);
    expect(moduleScore(record(skipped(17)), 'mm2-l01', NOW.getTime()).passed).toBe(false);
  });

  it('reads the newest answer of each item, so a retake replaces the last result', () => {
    const later = new Date(NOW.getTime() + 86_400_000);
    const both = record([...run(20, 10), ...run(20, 20, later)]);
    expect(moduleScore(both, 'mm2-l01', later.getTime())).toMatchObject({ asked: 20, right: 20, passed: true });
    const worse = record([...run(20, 20), ...run(20, 10, later)]);
    expect(moduleScore(worse, 'mm2-l01', later.getTime())).toMatchObject({ asked: 20, right: 10, passed: false });
  });

  it('reads one module at a time and ignores practice answers and other courses', () => {
    const rec = record([...run(20, 20), practice('mm3-l01', 'quiz', true, NOW.getTime())]);
    expect(moduleScore(rec, 'mm3-l01', NOW.getTime()).asked).toBe(0);
    expect(moduleScore(record(run(20, 20).map((e) => ({ ...e, course: 'med-surg' }))), 'mm2-l01', NOW.getTime()).asked).toBe(0);
    expect(moduleScore(record([practice('mm2-l01', 'quiz', true, NOW.getTime())]), 'mm2-l01', NOW.getTime()).asked).toBe(0);
  });

  it('ignores answers dated more than 5 minutes ahead', () => {
    const ahead = run(20, 20).map((e) => ({ ...e, at: NOW.getTime() + 6 * 60_000 }));
    expect(moduleScore(record(ahead), 'mm2-l01', NOW.getTime()).asked).toBe(0);
  });

  it('marks a passed module in the result, and sends nextGap past it', () => {
    const units2 = [unit('oral-meds', 'mm2-l01', ['quiz', 'step-builder']), unit('math-refresh', 'mm1-l02', ['quiz'])];
    const passed = run(20, 19, NOW).map((e, i) => (i === 19 ? e : { ...e, activity: i % 2 ? 'pretest-step-builder' : 'pretest-quiz' }));
    const gapInIv = pretestEvents([{ question: { unit: 1, skill: 0, module: 'math-refresh', activity: 'quiz', item: 'sample-quiz-1' }, correct: false }], new Date(NOW.getTime() + 1));
    const rec = record([...passed, ...gapInIv]);
    const result = pretestResult(units2, rec, NOW.getTime() + 60_000);
    expect(result.units.map((entry) => entry.score.passed)).toEqual([true, false]);
    expect(result.passed).toBe(1);
    // The one wrong answer sits in the passed module, so it is not counted as a gap to work on; the other module's gap is.
    expect(result.gaps).toBe(1);
    expect(nextGap(units2, rec, NOW.getTime() + 60_000)).toEqual({ unit: 1, skill: 0, mode: 'start' });
  });
});

describe('a pre-test never changes what practice measures', () => {
  const units = real;
  const answers: PretestAnswer[] = pretestQuestions(real).map((question) => ({ question, correct: true }));
  const rec = record(pretestEvents(answers, NOW));

  it('leaves every mastery level, the course percent and Up next exactly as with no answers', () => {
    expect(rec.events.length).toBe(answers.length);
    expect(rec.events.length).toBeGreaterThan(10);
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
