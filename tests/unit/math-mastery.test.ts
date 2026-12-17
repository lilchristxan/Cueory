import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { MATH_COURSE_ID, PRACTICE_LESSON } from '../../src/math/adaptive';
import { RECORDED_ACTIVITIES } from '../../src/math/adaptive-items';
import { courseUnits } from '../../src/math/course-units';
import { courseMastery, MASTERY_COURSE, MASTERY_LEVELS, MASTERY_NAMES, skillLevel, upNext, type MasteryAnswer, type MasteryUnit } from '../../src/math/mastery';
import { emptyAdaptive, type AdaptiveEvent, type AdaptiveRecord } from '../../src/scripts/adaptivestore';
import samples from '../../content/samples/math-practice.json';
import course from '../../content/samples/math-course/course.json';

const DAY = 86_400_000;
const NOW = Date.UTC(2026, 11, 2, 12);
/** One answer; by default each call is a different item (pass `item` to repeat one). */
const answer = (correct: boolean, daysAgo = 0, order = 0, item = `q-${daysAgo}-${order}`): MasteryAnswer => {
  const at = Date.UTC(2026, 11, 1, 12) - daysAgo * DAY + order;
  return { correct, at, day: new Date(at).toISOString().slice(0, 10), item };
};

// The answers below are dated around 1 December 2026; pin the clock so they are never "in the future" on any machine.
beforeAll(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(NOW); });
afterAll(() => { vi.useRealTimers(); });

describe('skillLevel: evidence rules', () => {
  it('does not count the same item answered right three times as proficient', () => {
    const repeats = [answer(true, 2, 0, 'same'), answer(true, 1, 0, 'same'), answer(true, 0, 0, 'same')];
    expect(skillLevel(repeats, NOW)).toBe('familiar');
  });
  it('keeps each item\'s latest answer: a later wrong repeat undoes an earlier right one', () => {
    expect(skillLevel([answer(true, 2, 0, 'same'), answer(false, 0, 0, 'same')], NOW)).toBe('attempted');
    expect(skillLevel([answer(false, 3, 0, 'same'), answer(true, 0, 0, 'same')], NOW)).toBe('familiar');
  });
  it('needs three different items right: two items right three times each is still familiar', () => {
    const list = [answer(true, 2, 0, 'a'), answer(true, 1, 0, 'b'), answer(true, 0, 0, 'a'), answer(true, 0, 1, 'b')];
    expect(skillLevel(list, NOW)).toBe('familiar');
  });
  it('is the same whatever order tied timestamps arrive in, and a tie goes to the wrong answer', () => {
    const right = { ...answer(true, 0, 0, 'tie'), at: NOW - 1000 };
    const wrong = { ...right, correct: false };
    expect(skillLevel([right, wrong], NOW)).toBe('attempted');
    expect(skillLevel([wrong, right], NOW)).toBe('attempted');
    const three = ['x', 'y', 'z'].map((item) => ({ ...answer(true, 0, 0, item), at: NOW - 1000 }));
    expect(skillLevel(three, NOW)).toBe(skillLevel([...three].reverse(), NOW));
    expect(skillLevel(three, NOW)).toBe('proficient');
  });
  it('counts days by the stored local day, so answers a minute apart across midnight are two days', () => {
    const at = (h: number, m: number) => Date.UTC(2026, 11, 1, h, m);
    const make = (item: string, when: number, day: string) => ({ correct: true, at: when, day, item });
    const across = [make('a', at(5, 0), '2026-11-30'), make('b', at(6, 59), '2026-11-30'), make('c', at(7, 0), '2026-12-01')];
    expect(skillLevel(across, NOW)).toBe('proficient');
    const threeDays = [make('a', at(1, 0), '2026-11-29'), make('b', at(6, 59), '2026-11-30'), make('c', at(7, 0), '2026-12-01')];
    expect(skillLevel(threeDays, NOW)).toBe('mastered');
  });
  it('ignores an answer dated in the future', () => {
    const future = { ...answer(false, 0, 0, 'future'), at: NOW + 3 * DAY };
    expect(skillLevel([future], NOW)).toBe('not-started');
    expect(skillLevel([answer(true, 1), future], NOW)).toBe('familiar');
  });
});

describe('skillLevel', () => {
  it('is not started with no answers', () => expect(skillLevel([])).toBe('not-started'));
  it('is attempted when the latest answer is wrong, even after right ones', () => {
    expect(skillLevel([answer(false)])).toBe('attempted');
    expect(skillLevel([answer(true, 3), answer(true, 2), answer(true, 1), answer(false, 0)])).toBe('attempted');
  });
  it('is familiar when the latest answer is right but the last three are not all right', () => {
    expect(skillLevel([answer(true)])).toBe('familiar');
    expect(skillLevel([answer(true, 1), answer(true, 0)])).toBe('familiar');
    expect(skillLevel([answer(true, 2), answer(false, 1), answer(true, 0)])).toBe('familiar');
  });
  it('is proficient with three right in a row on fewer than three days', () => {
    expect(skillLevel([answer(true, 0, 1), answer(true, 0, 2), answer(true, 0, 3)])).toBe('proficient');
    expect(skillLevel([answer(true, 1, 1), answer(true, 0, 2), answer(true, 0, 3)])).toBe('proficient');
  });
  it('is mastered with the last three right on three different days', () => {
    expect(skillLevel([answer(true, 2), answer(true, 1), answer(true, 0)])).toBe('mastered');
    // An older wrong answer does not matter once the last three are right.
    expect(skillLevel([answer(false, 5), answer(true, 2), answer(true, 1), answer(true, 0)])).toBe('mastered');
  });
  it('reads the answers by time, not by the order given', () => {
    expect(skillLevel([answer(true, 0), answer(false, 2), answer(true, 1)])).toBe('familiar');
    expect(skillLevel([answer(true, 0), answer(true, 2), answer(true, 1)])).toBe('mastered');
  });
  it('has a name for every level', () => {
    for (const level of MASTERY_LEVELS) expect(MASTERY_NAMES[level].length).toBeGreaterThan(0);
  });
});

const event = (lesson: string, activity: string, a: MasteryAnswer, course = MASTERY_COURSE): AdaptiveEvent => ({
  course, module: lesson.split('-')[0]!, lesson, concept: lesson, level: 'apply', item: a.item, activity, correct: a.correct, day: a.day, at: a.at,
});
const record = (events: AdaptiveEvent[]): AdaptiveRecord => ({ ...emptyAdaptive(), events });
const units: MasteryUnit[] = [
  { id: 'one', lesson: 'mm1-l01', skills: [{ activity: 'step-builder' }, { activity: 'quiz' }] },
  { id: 'two', lesson: 'mm1-l02', skills: [{ activity: 'step-builder' }] },
];

describe('courseMastery', () => {
  it('shows nothing earned with no answers, and never invents progress', () => {
    const mastery = courseMastery(units, emptyAdaptive());
    expect(mastery.skills).toBe(3);
    expect(mastery.percent).toBe(0);
    expect(mastery.proficient).toBe(0);
    expect(mastery.units.flatMap((unit) => unit.levels)).toEqual(['not-started', 'not-started', 'not-started']);
  });
  it('reads only the answers of its own lesson, activity and course', () => {
    const mastery = courseMastery(units, record([
      event('mm1-l01', 'step-builder', answer(true)),
      event('mm1-l01', 'quiz', answer(true), 'other-course'),
      event('mm1-l02', 'quiz', answer(true)),
    ]));
    expect(mastery.units[0]!.levels).toEqual(['familiar', 'not-started']);
    expect(mastery.units[1]!.levels).toEqual(['not-started']);
  });
  it('counts points: familiar 1, proficient 2, mastered 3, of 3 per skill', () => {
    const mastered = [2, 1, 0].map((d) => event('mm1-l01', 'step-builder', answer(true, d)));
    const proficient = [1, 2, 3].map((n) => event('mm1-l02', 'step-builder', answer(true, 0, n)));
    const mastery = courseMastery(units, record([...mastered, ...proficient, event('mm1-l01', 'quiz', answer(true))]));
    expect(mastery.proficient).toBe(2);
    expect(mastery.percent).toBe(Math.round((100 * (3 + 2 + 1)) / 9));
  });
  it('has no skills and 0 percent for an empty course', () => expect(courseMastery([], emptyAdaptive()).percent).toBe(0));
});

describe('upNext and future-dated answers', () => {
  it('does not let a future-dated answer pin up next', () => {
    const future = { ...answer(false, 0, 0, 'f'), at: NOW + 5 * DAY, day: '2026-12-07' };
    const mastery = courseMastery(units, record([
      event('mm1-l01', 'step-builder', answer(false, 2)),
      event('mm1-l02', 'step-builder', answer(false, 1)),
      event('mm1-l01', 'quiz', future),
    ]), NOW);
    expect(mastery.units[0]!.levels).toEqual(['attempted', 'not-started']);
    expect(upNext(mastery)).toEqual({ unit: 1, skill: 0, mode: 'continue' });
  });
});

describe('upNext', () => {
  it('starts at the first skill when nothing has been answered', () => {
    expect(upNext(courseMastery(units, emptyAdaptive()))).toEqual({ unit: 0, skill: 0, mode: 'start' });
  });
  it('continues the begun skill answered most recently', () => {
    const next = upNext(courseMastery(units, record([
      event('mm1-l01', 'step-builder', answer(true, 3)),
      event('mm1-l02', 'step-builder', answer(false, 1)),
    ])));
    expect(next).toEqual({ unit: 1, skill: 0, mode: 'continue' });
  });
  it('moves on to a skill not started once the begun ones are proficient', () => {
    const next = upNext(courseMastery(units, record([1, 2, 3].map((n) => event('mm1-l01', 'step-builder', answer(true, 0, n))))));
    expect(next).toEqual({ unit: 0, skill: 1, mode: 'start' });
  });
  it('goes back to the first skill below mastered when all have been begun, and to nothing when all are mastered', () => {
    const all = (lesson: string, activity: string, days: number[]) => days.map((d) => event(lesson, activity, answer(true, d)));
    const almost = record([...all('mm1-l01', 'step-builder', [0, 0.1, 0.2]), ...all('mm1-l01', 'quiz', [2, 1, 0]), ...all('mm1-l02', 'step-builder', [2, 1, 0])]);
    expect(upNext(courseMastery(units, almost))).toEqual({ unit: 0, skill: 0, mode: 'continue' });
    const done = record([...all('mm1-l01', 'step-builder', [2, 1, 0]), ...all('mm1-l01', 'quiz', [2, 1, 0]), ...all('mm1-l02', 'step-builder', [2, 1, 0])]);
    expect(upNext(courseMastery(units, done))).toBeNull();
  });
});

describe('the unit list from the course samples', () => {
  const list = courseUnits(course.modules as never, samples as never, PRACTICE_LESSON, RECORDED_ACTIVITIES, course.tiles.map((tile) => tile.activity ?? ''));
  it('uses the adaptive store course id', () => expect(MASTERY_COURSE).toBe(MATH_COURSE_ID));
  it('has one unit per module, each tied to a course-map lesson', () => {
    expect(list).toHaveLength(10);
    for (const unit of list) expect(unit.lesson, unit.id).toMatch(/^mm\d-l\d{2}$/);
  });
  it('offers only practice that saves answers, never the measure-it board', () => {
    for (const unit of list) {
      expect(unit.skills.length, unit.id).toBeGreaterThan(0);
      for (const skill of unit.skills) {
        expect(RECORDED_ACTIVITIES).toContain(skill.activity);
        expect(skill.href).toBe(`/learn/math/${unit.id}/practice/${skill.activity}`);
      }
    }
    expect(list.flatMap((unit) => unit.skills.map((skill) => skill.activity))).not.toContain('measure-it');
  });
  it('lists each unit\'s skills in the practice tile order', () => {
    const oral = list.find((unit) => unit.id === 'oral-meds')!;
    expect(oral.skills.map((skill) => skill.activity)).toEqual(['step-builder', 'is-this-safe', 'quiz', 'pump']);
  });
});
