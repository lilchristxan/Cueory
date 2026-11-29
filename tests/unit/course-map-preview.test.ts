import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseLessonMap } from '../../src/islands/lessonmap';
import { lessonWord, OPEN_UNITS, previewView, sampleOpenLessons, SCENARIOS, type ScenarioId } from '../../src/islands/adaptive-learning/course-map-preview';

const { units } = parseLessonMap(readFileSync('docs/curriculum/medsurg-lesson-map.csv', 'utf8'));
const view = (id: ScenarioId) => previewView(units, id);

describe('course map preview view model', () => {
  it('lists all 19 units in order, each with its lesson count', () => {
    const v = view('start');
    expect(v.units).toHaveLength(19);
    expect(v.units.map((u) => u.number)).toEqual(Array.from({ length: 19 }, (_, i) => i + 1));
    expect(v.units.map((u) => u.id)).toEqual(units.map((u) => u.id));
    for (const unit of v.units) expect(unit.lessonCount).toBe(unit.topics.reduce((s, t) => s + t.lessons.length, 0));
  });

  it('treats only the first units as open and the rest as coming soon', () => {
    const open = sampleOpenLessons(units);
    const v = view('start');
    v.units.forEach((unit, index) => {
      if (index < OPEN_UNITS) expect(unit.status).toBe('not started');
      else expect(unit.status).toBe('coming soon');
    });
    expect(v.units.flatMap((u) => u.topics.flatMap((t) => t.lessons)).filter((l) => l.state !== 'coming soon')).toHaveLength(open.size);
  });

  it('just starting recommends the first lesson and lists other open lessons', () => {
    const v = view('start');
    expect(v.next?.lesson).toBe(units[0]!.topics[0]!.lessons[0]!.lesson_id);
    expect(v.alternatives.length).toBeGreaterThan(0);
    expect(v.alternatives.some((a) => a.lesson === v.next?.lesson)).toBe(false);
  });

  it('midway recommends the lesson with a review due, with a plain reason', () => {
    const v = view('midway');
    const lessons = v.units.flatMap((u) => u.topics.flatMap((t) => t.lessons));
    const due = lessons.find((l) => l.reviewDue);
    expect(due).toBeDefined();
    expect(v.next?.lesson).toBe(due!.id);
    expect(v.next?.kind).toBe('review');
    expect(v.next?.reason).toMatch(/review/);
    expect(lessons.filter((l) => l.state === 'complete')).toHaveLength(1);
  });

  it('most of unit 1 done leaves unit 1 in progress and keeps going on the last started lesson', () => {
    const v = view('unit-one');
    const first = v.units[0]!;
    const lessons = first.topics.flatMap((t) => t.lessons);
    expect(first.status).toBe('in progress');
    expect(lessons.filter((l) => l.state === 'complete')).toHaveLength(lessons.length - 2);
    expect(v.next?.kind).toBe('keep going');
  });

  it('gives each scenario a different recommended lesson or reason', () => {
    const picks = SCENARIOS.map((s) => `${view(s.id).next?.lesson}|${view(s.id).next?.kind}`);
    expect(new Set(picks).size).toBe(3);
  });

  it('is deterministic', () => {
    expect(view('midway')).toEqual(view('midway'));
  });

  it('words every state in plain words', () => {
    expect(lessonWord('not started')).toBe('not started');
    expect(lessonWord('coming soon')).toBe('coming soon');
    expect(lessonWord('complete')).toBe('complete');
    expect(lessonWord('ready')).toBe('ready');
    expect(lessonWord('practice')).toMatch(/^in progress: /);
  });
});
