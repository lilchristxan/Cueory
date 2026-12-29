import { describe, expect, it } from 'vitest';
import type { MapUnit } from '../../src/islands/lessonmap';
import type { CatalogLesson } from '../../src/lessons/catalog';
import { studyModes } from '../../src/config/modes';
import { buildUnitPlan, curriculumSummary, lessonsOpenOnBuild } from '../../src/lessons/unitplan';

const unit: MapUnit = {
  id: 'U01',
  title: 'unit one',
  topics: [
    { id: 'U01-T01', title: 'topic one', lessons: [
      { lesson_id: 'U01-T01-L01', title: 'first lesson', row: 2 },
      { lesson_id: 'U01-T01-L02', title: 'second lesson', row: 3 },
    ] },
    { id: 'U01-T02', title: 'topic two', lessons: [
      { lesson_id: 'U01-T02-L01', title: 'third lesson', row: 4 },
    ] },
  ],
};

function fake(partial: Partial<CatalogLesson> & { id: string }): CatalogLesson {
  return {
    slug: partial.id, href: '/learn/' + partial.id, name: partial.id, context: '', short: '', about: '',
    labeled: false, modes: [], ...partial,
  };
}

const openLesson = fake({
  id: 'u01-t01-l01', curriculumId: 'U01-T01-L01', href: '/learn/u01-t01-l01',
  modes: [
    { id: 'cards', href: '/learn/u01-t01-l01/cards' },
    { id: 'learn', href: '/learn/u01-t01-l01/learn-mode' },
    { id: 'label-it', href: '/learn/u01-t01-l01/label-it' },
  ],
});
const outside = fake({ id: 'u09-t01-l01', curriculumId: 'U09-T01-L01', modes: [{ id: 'cards', href: '/x' }] });
const legacy = fake({ id: 'study-skills-01', modes: [{ id: 'cards', href: '/y' }] });

describe('buildUnitPlan', () => {
  const plan = buildUnitPlan(unit, [openLesson, outside, legacy]);

  it('numbers lessons by topic and position', () => {
    expect(plan.topics.map((t) => t.lessons.map((l) => l.number))).toEqual([['1.1', '1.2'], ['2.1']]);
  });
  it('keeps titles and topic ids from the map', () => {
    expect(plan.topics[1]!.title).toBe('topic two');
    expect(plan.topics[0]!.lessons[1]!.title).toBe('second lesson');
  });
  it('counts lessons and open lessons, ignoring lessons outside the unit', () => {
    expect(plan.lessonCount).toBe(3);
    expect(plan.openCount).toBe(1);
  });
  it('opens a lesson with its href and labelled modes', () => {
    const lesson = plan.topics[0]!.lessons[0]!;
    expect(lesson.open).toBe(true);
    expect(lesson.href).toBe('/learn/u01-t01-l01');
    expect(lesson.modes).toEqual([
      { id: 'cards', href: '/learn/u01-t01-l01/cards', label: 'Cards' },
      { id: 'learn', href: '/learn/u01-t01-l01/learn-mode', label: 'Learn' },
      { id: 'label-it', href: '/learn/u01-t01-l01/label-it', label: 'Label it' },
    ]);
  });
  it('takes labels from the study-mode config', () => {
    const names = new Map(studyModes.map((m) => [m.id, m.name.replace(/^[a-z]/, (c) => c.toUpperCase())]));
    for (const mode of plan.topics[0]!.lessons[0]!.modes) expect(mode.label).toBe(names.get(mode.id as never));
  });
  it('leaves a closed lesson without href or modes', () => {
    expect(plan.topics[0]!.lessons[1]).toEqual({ number: '1.2', title: 'second lesson', open: false, modes: [], objectives: [] });
  });
  it('attaches objectives by lesson id, for open and closed lessons', () => {
    const objectives = new Map([['U01-T01-L01', [{ id: 'U01-T01-L01-O01', text: 'first objective' }]]]);
    const result = buildUnitPlan(unit, [openLesson], objectives);
    expect(result.topics[0]!.lessons[0]!.objectives).toEqual([{ id: 'U01-T01-L01-O01', text: 'first objective' }]);
    expect(result.topics[0]!.lessons[1]!.objectives).toEqual([]);
  });
  it('drops a mode that has no label rather than inventing one', () => {
    const odd = fake({ id: 'u01-t02-l01', curriculumId: 'U01-T02-L01', modes: [{ id: 'mystery' as never, href: '/z' }, { id: 'cards', href: '/c' }] });
    const result = buildUnitPlan(unit, [odd]);
    expect(result.topics[1]!.lessons[0]!.modes.map((m) => m.id)).toEqual(['cards']);
  });
  it('handles an empty catalog and an empty unit', () => {
    expect(buildUnitPlan(unit, []).openCount).toBe(0);
    expect(buildUnitPlan({ id: 'U02', title: 't', topics: [] }, [openLesson])).toEqual({ topics: [], openCount: 0, lessonCount: 0 });
  });
  it('uses the first catalog entry when a curriculum id repeats', () => {
    const dup = fake({ id: 'dup', curriculumId: 'U01-T01-L01', href: '/learn/dup' });
    expect(buildUnitPlan(unit, [openLesson, dup]).topics[0]!.lessons[0]!.href).toBe('/learn/u01-t01-l01');
  });
});

describe('build-specific hold of sample lessons', () => {
  const live = { WORKERS_CI: '1', WORKERS_CI_BRANCH: 'main' };
  const staging = { WORKERS_CI: '1', WORKERS_CI_BRANCH: 'staging' };
  const sample = fake({
    id: 'u01-t01-l01', curriculumId: 'U01-T01-L01', labeled: true, href: '/learn/u01-t01-l01',
    modes: [{ id: 'cards', href: '/learn/u01-t01-l01/cards' }],
  });

  it('keeps a sample lesson closed with no links on the live build and open with links on staging', () => {
    const onLive = buildUnitPlan(unit, lessonsOpenOnBuild([sample], live));
    expect(onLive.openCount).toBe(0);
    expect(onLive.topics[0]!.lessons[0]).toMatchObject({ open: false, modes: [] });
    expect(onLive.topics[0]!.lessons[0]!.href).toBeUndefined();

    const onStaging = buildUnitPlan(unit, lessonsOpenOnBuild([sample], staging));
    expect(onStaging.openCount).toBe(1);
    expect(onStaging.topics[0]!.lessons[0]).toMatchObject({ open: true, href: '/learn/u01-t01-l01' });
    expect(onStaging.topics[0]!.lessons[0]!.modes.map((mode) => mode.href)).toEqual(['/learn/u01-t01-l01/cards']);
  });

  it('always opens a published lesson, on any build', () => {
    expect(lessonsOpenOnBuild([openLesson], live)).toEqual([openLesson]);
  });
});

describe('curriculumSummary', () => {
  it('counts coming soon only from blocks that are not open', () => {
    expect(curriculumSummary([unit], [])).toBe('1 planned units · 3 lessons coming soon.');
    expect(curriculumSummary([unit], [openLesson])).toBe('1 planned units · 2 lessons coming soon.');
    expect(curriculumSummary([unit], [openLesson, outside, legacy])).toBe('1 planned units · 2 lessons coming soon.');
  });

  it('says "1 lesson" for one and counts a held sample as still coming soon', () => {
    const second = fake({ id: 'u01-t01-l02', curriculumId: 'U01-T01-L02' });
    const third = fake({ id: 'u01-t02-l01', curriculumId: 'U01-T02-L01' });
    expect(curriculumSummary([unit], [openLesson, second])).toBe('1 planned units · 1 lesson coming soon.');
    const sample = fake({ id: 'u01-t01-l01', curriculumId: 'U01-T01-L01', labeled: true });
    const live = { WORKERS_CI: '1', WORKERS_CI_BRANCH: 'main' };
    expect(curriculumSummary([unit], lessonsOpenOnBuild([sample, second, third], live))).toBe('1 planned units · 1 lesson coming soon.');
  });
});
