import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  ACTIVITY_TAGS, clockFor, lessonHref, mathGuide, openMathLessons, practiceEvent, PRACTICE_LESSON, recordPractice, startedLessons,
} from '../../src/math/adaptive';
import { mathUnitsFromCsv } from '../../src/math/adaptive-units';
import { lessonItems } from '../../src/math/adaptive-items';
import { lessonUsedUp } from '../../src/math/adaptive';
import { cleanEvent, readAdaptive, type AdaptiveEvent } from '../../src/scripts/adaptivestore';
import type { KeyValueStorage } from '../../src/scripts/storage';
import samples from '../../content/samples/math-practice.json';

const units = mathUnitsFromCsv(readFileSync('content/curriculum/blocks-v4.csv', 'utf8'));
const lessons = units.flatMap((unit) => unit.topics.flatMap((topic) => topic.lessons));
const memory = (): KeyValueStorage => {
  const data: Record<string, string> = {};
  return { getItem: (k) => data[k] ?? null, setItem: (k, v) => void (data[k] = v), removeItem: (k) => void delete data[k] };
};
const at = (day: number) => new Date(2026, 10, day, 12);

describe('med math adaptive map', () => {
  it('reads MM1 to MM4 with lowercase ids', () => {
    expect(units.map((u) => u.id)).toEqual(['mm1', 'mm2', 'mm3', 'mm4']);
    expect(lessons[0]).toMatchObject({ lesson_id: 'mm1-l01', title: 'units and conversions' });
    expect(lessons.every((l) => /^mm\d-l\d{2}$/.test(l.lesson_id))).toBe(true);
  });

  it('ties every sample practice page to a real lesson with a distinct page each', () => {
    const ids = new Set(lessons.map((l) => l.lesson_id));
    expect(Object.values(PRACTICE_LESSON).every((id) => ids.has(id))).toBe(true);
    expect(new Set(Object.values(PRACTICE_LESSON)).size).toBe(Object.keys(PRACTICE_LESSON).length);
    for (const page of samples.pages) expect(PRACTICE_LESSON[page.module], page.module).toBeDefined();
    for (const activity of Object.keys(samples.problems)) expect(ACTIVITY_TAGS[activity], activity).toBeDefined();
    expect(lessonHref('mm2-l01')).toBe('/learn/math/oral-meds/practice/step-builder');
    expect(lessonHref('mm4-l04')).toBeUndefined();
  });

  it('builds events the store accepts', () => {
    const e = practiceEvent('oral-meds', 'quiz', 'sample-quiz-1', true, clockFor(at(29)), 4)!;
    expect(cleanEvent(e)).toEqual(e);
    expect(e).toMatchObject({ course: 'med-math', module: 'mm2', lesson: 'mm2-l01', concept: 'mm2-l01', level: 'understand', activity: 'quiz' });
    expect(practiceEvent('not-a-page', 'quiz', 'x', true, clockFor(at(29)))).toBeUndefined();
    expect(practiceEvent('oral-meds', 'nope', 'x', true, clockFor(at(29)))).toBeUndefined();
  });
});

describe('next for you', () => {
  it('moves on from a lesson whose items are all answered right, without marking it mastered', () => {
    const items = lessonItems();
    const offered = items['mm2-l01']!;
    expect(offered.length).toBeGreaterThan(0);
    const events: AdaptiveEvent[] = [];
    // Ten days of right answers to everything oral meds offers.
    for (let day = 1; day <= 10; day++) {
      for (const key of offered) {
        const [activity, item] = key.split('|') as [string, string];
        events.push(practiceEvent('oral-meds', activity, item, true, clockFor(at(day)))!);
      }
    }
    const record = { version: 1 as const, events };
    expect(lessonUsedUp('mm2-l01', record, items)).toBe(true);
    const today = clockFor(at(11));
    expect(mathGuide(units, record, today).recommended?.lesson).toBe('mm2-l01');
    const moved = mathGuide(units, record, today, undefined, items).recommended;
    expect(moved?.lesson).not.toBe('mm2-l01');
    expect(moved).toBeDefined();
    // One wrong latest answer means the lesson still has something to work on.
    const missed = { version: 1 as const, events: [...events, practiceEvent('oral-meds', offered[0]!.split('|')[0]!, offered[0]!.split('|')[1]!, false, clockFor(at(11)))!] };
    expect(lessonUsedUp('mm2-l01', missed, items)).toBe(false);
  });

  it('opens a started lesson at the activity that needs another go', () => {
    const ev = (activity: string, item: string, correct: boolean, day: number) => practiceEvent('oral-meds', activity, item, correct, clockFor(at(day)))!;
    const record = (...events: AdaptiveEvent[]) => ({ version: 1 as const, events });
    // A missed quiz is reviewed in the quiz, even after a later right step builder answer.
    expect(lessonHref('mm2-l01', record(ev('quiz', 'sample-quiz-1', false, 3), ev('step-builder', 'sample-step-1', true, 4))))
      .toBe('/learn/math/oral-meds/practice/quiz');
    // A miss that was later answered right no longer counts; then the activity practiced longest ago comes first.
    expect(lessonHref('mm2-l01', record(
      ev('is-this-safe', 'sample-safe-1', true, 2), ev('quiz', 'sample-quiz-1', false, 3), ev('quiz', 'sample-quiz-1', true, 5),
    ))).toBe('/learn/math/oral-meds/practice/is-this-safe');
    // With what the lesson offers: a right step builder answer moves on to an activity not tried yet.
    const items = lessonItems();
    const offered = items['mm2-l01']!.map((key) => key.split('|')[0]);
    const firstUntried = offered.find((activity) => activity !== 'step-builder')!;
    expect(lessonHref('mm2-l01', record(ev('step-builder', 'sample-step-1', true, 4)), items))
      .toBe(`/learn/math/oral-meds/practice/${firstUntried}`);
    // A miss still comes before anything untried.
    expect(lessonHref('mm2-l01', record(ev('quiz', 'sample-quiz-1', false, 4)), items)).toBe('/learn/math/oral-meds/practice/quiz');
    // Nothing stored for the lesson (or older events without an activity): the step builder.
    const { activity: _dropped, ...noActivity } = ev('quiz', 'sample-quiz-1', false, 3);
    expect(lessonHref('mm2-l01', record(noActivity))).toBe('/learn/math/oral-meds/practice/step-builder');
    expect(lessonHref('mm2-l01', record())).toBe('/learn/math/oral-meds/practice/step-builder');
  });

  const today = clockFor(at(29));
  it('starts at the first open lesson', () => {
    const guide = mathGuide(units, readAdaptive(memory()), today);
    expect(guide.recommended).toMatchObject({ lesson: 'mm1-l01', kind: 'start' });
  });

  it('moves to a lesson once it is started, and asks for a review after a miss', () => {
    const storage = memory();
    expect(recordPractice(storage, 'oral-meds', 'quiz', 'sample-quiz-1', true, 4, at(29))).toBe(true);
    const guide = mathGuide(units, readAdaptive(storage), clockFor(at(29)));
    expect(guide.recommended).toMatchObject({ lesson: 'mm2-l01', kind: 'keep going' });
    expect(guide.alsoOpen.map((l) => l.lesson)).not.toContain('mm2-l01');
    const missed = memory();
    recordPractice(missed, 'oral-meds', 'quiz', 'sample-quiz-1', false, 4, at(29));
    expect(mathGuide(units, readAdaptive(missed), clockFor(at(29))).recommended).toMatchObject({ lesson: 'mm2-l01', kind: 'review' });
  });

  it('can be limited to one unit', () => {
    const guide = mathGuide(units, readAdaptive(memory()), today, 'mm3');
    expect(guide.recommended?.lesson).toBe('mm3-l01');
    expect(guide.units.map((u) => u.id)).toEqual(['mm3']);
  });

  it('suggests a review once answered cards are overdue', () => {
    const storage = memory();
    recordPractice(storage, 'oral-meds', 'quiz', 'sample-quiz-1', true, 4, at(1));
    const guide = mathGuide(units, readAdaptive(storage), clockFor(at(29)));
    expect(guide.recommended).toMatchObject({ lesson: 'mm2-l01', kind: 'review' });
  });

  it('ignores other courses and events the engine cannot place', () => {
    const base = practiceEvent('oral-meds', 'quiz', 'sample-quiz-1', true, today)!;
    const events: AdaptiveEvent[] = [{ ...base, course: 'fundamentals' }];
    expect(startedLessons({ version: 1, events }).size).toBe(0);
    expect(openMathLessons().has('mm1-l01')).toBe(true);
  });

  it('records nothing for an unknown page or blocked storage', () => {
    expect(recordPractice(memory(), 'nope', 'quiz', 'x', true)).toBe(false);
    expect(recordPractice(undefined, 'oral-meds', 'quiz', 'x', true)).toBe(false);
  });
});
