import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { mathCourseSchema, pathSteps } from '../../src/math/course-schema';

const raw = JSON.parse(readFileSync(new URL('../../content/samples/math-course/course.json', import.meta.url), 'utf8'));
const course = mathCourseSchema.parse(raw);

describe('nursing math course sample data', () => {
  it('is labeled as a sample held for nurse review', () => {
    expect(course.status).toBe('sample');
    expect(course.label).toBe('Sample, held for nurse review');
  });

  it('has 10 modules and 50 lessons in order, with the titles of the approved boards', () => {
    expect(course.modules).toHaveLength(10);
    expect(course.modules.reduce((sum, module) => sum + module.lessons.length, 0)).toBe(50);
    expect(course.modules.map((module) => module.name)).toEqual([
      'Math Refresh', 'Units & Conversions', 'Intake & Output', 'Orders & Labels', 'Oral Meds',
      'Injections & Syringes', 'Weight-Based Dosing', 'IV Fluids & Infusions', 'Piggybacks & IV Push', 'Critical-Care Drips',
    ]);
    expect(course.modules.map((module) => module.lessons.length)).toEqual([6, 5, 4, 5, 5, 6, 5, 5, 4, 5]);
    expect(course.modules.reduce((sum, module) => sum + module.done, 0)).toBe(20);
  });

  it('keeps the sample progress inside the course', () => {
    const here = course.modules.find((module) => module.id === course.current.module);
    expect(here?.name).toBe('Oral Meds');
    expect(here?.lessons[course.current.lesson - 1]?.title).toBe('Oral Liquids');
    expect(pathSteps).toHaveLength(6);
  });

  it('gives Oral Meds one problem solved three ways that agree', () => {
    const page = course.modulePages.find((candidate) => candidate.module === 'oral-meds');
    expect(page?.threeWays.methods).toHaveLength(3);
    for (const method of page!.threeWays.methods) expect(method.work.join(' ')).toContain('10 mL');
  });

  it('has ten worksheet problems plus a bonus, each with a setup and an answer', () => {
    expect(course.worksheet.problems).toHaveLength(10);
    for (const problem of [...course.worksheet.problems, course.worksheet.bonus]) {
      expect(problem.setup.length).toBeGreaterThan(0);
      expect(problem.answer.length).toBeGreaterThan(0);
    }
  });

  it('points tiles and next-up items only at known practice pages', () => {
    const modules = new Set(course.modules.map((module) => module.id));
    for (const item of course.scorecard.nextUp) expect(modules.has(item.module)).toBe(true);
    expect(course.tiles.map((tile) => tile.activity).filter(Boolean)).toEqual(['step-builder', 'measure-it', 'is-this-safe', 'quiz']);
  });

  it('rejects data with a missing module, a wrong count or a lost label', () => {
    expect(mathCourseSchema.safeParse({ ...raw, modules: raw.modules.slice(1) }).success).toBe(false);
    expect(mathCourseSchema.safeParse({ ...raw, label: 'final' }).success).toBe(false);
    // The home page's current lesson and the module page's done count must agree.
    expect(mathCourseSchema.safeParse({ ...raw, current: { ...raw.current, lesson: raw.current.lesson + 1 } }).success).toBe(false);
    const moved = raw.modules.map((module: { id: string; done: number }) => (module.id === raw.current.module ? { ...module, done: module.done + 1 } : module));
    expect(mathCourseSchema.safeParse({ ...raw, modules: moved }).success).toBe(false);
    const swapped = structuredClone(raw);
    swapped.modules[0].lessons.pop();
    expect(mathCourseSchema.safeParse(swapped).success).toBe(false);
  });
});
