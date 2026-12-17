import { describe, expect, it } from 'vitest';
import { courseGuide, type StartedLesson } from '../../src/islands/adaptive-learning/course-guide';
import { emptyProgress, recordModuleAnswer, type ModuleProgress, type ModuleShape } from '../../src/islands/adaptive-learning/module-path';
import { calendarDay, dayNumber, type StudyClock } from '../../src/islands/adaptive-learning/calendar';
import type { MapUnit } from '../../src/islands/lessonmap';

// Labeled sample units and shapes: ids and titles only, no clinical content.
const lesson = (id: string, row: number) => ({ lesson_id: id, title: `Sample ${id}`, row });
const units: MapUnit[] = [
  { id: 'U01', title: 'Sample unit one', topics: [{ id: 'U01-T01', title: 'Sample topic', lessons: [lesson('U01-T01-L01', 2), lesson('U01-T01-L02', 3)] }] },
  { id: 'U02', title: 'Sample unit two', topics: [{ id: 'U02-T01', title: 'Sample topic', lessons: [lesson('U02-T01-L01', 4)] }] },
];
const shape: ModuleShape = { concepts: ['sample-a'], practiceTechniques: ['flashcards'] };
const day = dayNumber('2028-01-01');
const clockOn = (offset: number): StudyClock => ({ day: calendarDay(day + offset), now: (day + offset + 0.5) * 86_400_000 });
const today = clockOn(0);
const all = new Set(['U01-T01-L01', 'U01-T01-L02', 'U02-T01-L01']);

let counter = 0;
const answered = (progress: ModuleProgress, n: number, clock: StudyClock): ModuleProgress => {
  let next = progress;
  for (let i = 0; i < n; i++) next = recordModuleAnswer(next, 'sample-a', 'remember', true, { technique: 'learning questions', itemId: `guide-item-${++counter}`, clock });
  return next;
};
const started = (progress: ModuleProgress): StartedLesson => ({ shape, progress });
const complete = (): ModuleProgress => ({ ...emptyProgress(), watched: true, read: true, diagnosed: true, examDone: true });
const midPath = (clock: StudyClock): ModuleProgress => answered({ ...emptyProgress(), watched: true, read: true, diagnosed: true }, 4, clock);

describe('course guide', () => {
  it('recommends the first open lesson when nothing is started', () => {
    const guide = courseGuide(units, all, new Map(), today);
    expect(guide.recommended).toMatchObject({ lesson: 'U01-T01-L01', kind: 'start' });
    expect(guide.alsoOpen.map((l) => l.lesson)).toEqual([...all]);
    expect(guide.units.map((u) => u.status)).toEqual(['not started', 'not started']);
    expect(guide.summary.modules).toBe(0);
  });

  it('puts a lesson with review due ahead of a new lesson', () => {
    const old = clockOn(-60);
    const guide = courseGuide(units, all, new Map([['U01-T01-L02', started(midPath(old))]]), today);
    expect(guide.recommended).toMatchObject({ lesson: 'U01-T01-L02', kind: 'review' });
    expect(guide.alsoOpen.map((l) => l.lesson)).toEqual(['U01-T01-L01', 'U02-T01-L01']);
    expect(guide.units[0]!.status).toBe('in progress');
    expect(guide.summary.modules).toBe(1);
  });

  it('keeps a lesson in progress ahead of a new one when no review is due', () => {
    const progress = { ...emptyProgress(), watched: true, read: true };
    const guide = courseGuide(units, all, new Map([['U01-T01-L02', started(progress)]]), today);
    expect(guide.recommended).toMatchObject({ lesson: 'U01-T01-L02', kind: 'keep going' });
    expect(guide.units[0]!.lessons[1]!.state).toBe('practice');
  });

  it('moves to the next new lesson when every started lesson is complete', () => {
    const guide = courseGuide(units, all, new Map([['U01-T01-L01', started(complete())]]), today);
    expect(guide.recommended).toMatchObject({ lesson: 'U01-T01-L02', kind: 'start' });
    expect(guide.units[0]!.counts.complete).toBe(1);
    expect(guide.summary.stages.complete).toBe(1);
  });

  it('never recommends or lists a closed lesson, and marks it coming soon', () => {
    const open = new Set(['U02-T01-L01']);
    const guide = courseGuide(units, open, new Map(), today);
    expect(guide.recommended?.lesson).toBe('U02-T01-L01');
    expect(guide.alsoOpen.map((l) => l.lesson)).toEqual(['U02-T01-L01']);
    expect(guide.units[0]!.status).toBe('coming soon');
    expect(guide.units[0]!.lessons.every((l) => l.state === 'coming soon')).toBe(true);
    const none = courseGuide(units, new Set(), new Map(), today);
    expect(none.recommended).toBeUndefined();
    expect(none.alsoOpen).toEqual([]);
  });

  it('marks a unit complete when all its open lessons are complete', () => {
    const map = new Map([['U02-T01-L01', started(complete())]]);
    const guide = courseGuide(units, new Set(['U02-T01-L01']), map, today);
    expect(guide.units[1]!.status).toBe('complete');
    expect(guide.recommended).toBeUndefined();
  });

  it('is deterministic', () => {
    const map = new Map([['U01-T01-L02', started(midPath(clockOn(-60)))]]);
    expect(courseGuide(units, all, map, today)).toEqual(courseGuide(units, all, map, today));
  });
});
