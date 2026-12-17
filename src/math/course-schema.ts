import { z } from 'astro/zod';

/**
 * The nursing math course (v2) is content, not code: one labeled sample file in content/samples/math-course/. Every
 * number, name and problem in it is a sample, and every drug or dose sample is held for nurse review. The shape is
 * checked here at build time (src/content.config.ts) and by tests/unit/math-course.test.ts.
 */
const slug = z.string().regex(/^[a-z0-9-]+$/, 'use lowercase letters, digits and dashes only');
const text = z.string().min(1, 'this cannot be empty').max(400, 'too long: keep it to 400 characters or fewer');

/** The six steps of a module's path, in order (module page stepper). */
export const pathSteps = ['watch & read', 'practice', 'quiz', 'adaptive practice', 'practice exam', 'review later'] as const;

export const practiceActivities = ['step-builder', 'measure-it', 'is-this-safe', 'quiz', 'pump'] as const;
export type PracticeActivity = (typeof practiceActivities)[number];

export const moduleSchema = z.object({
  id: slug,
  number: z.string().regex(/^\d{2}$/, 'two digits, such as 05'),
  name: text,
  blurb: text,
  /** Sample progress: lessons finished in this module. */
  done: z.number().int().min(0),
  /** Shown on the course home when the module is best taken later, such as "best after module 5". */
  note: z.string().max(80).optional(),
  /** Which step of the path the student is on (1 to 6), for the module the student is in. */
  pathStep: z.number().int().min(1).max(6).optional(),
  /** Where the module sits against the reference course, on the lesson map. */
  reference: text,
  lessons: z
    .array(
      z.object({
        title: text,
        /** True when cueory added the lesson: it is not in the reference course (lesson map dot). */
        addedByCueory: z.boolean(),
        minutes: z.number().int().positive(),
      }),
    )
    .min(1),
});

const method = z.object({ name: text, work: z.array(text).min(1).max(3) });

export const mathCourseSchema = z
  .object({
    status: z.literal('sample'),
    label: z.literal('sample, held for nurse review'),
    title: text,
    intro: text,
    referenceLessonCount: z.number().int().positive(),
    /** The module the student is in, for the continue button and the "you're here" card. */
    current: z.object({ module: slug, lesson: z.number().int().positive() }),
    finalExam: text,
    modules: z.array(moduleSchema).length(10, 'the course has exactly 10 modules'),
    moduleEnds: z.array(z.object({ icon: z.string(), label: text })).min(1),
    inEveryModule: z.array(text).min(1),
    modulePages: z.array(
      z.object({
        module: slug,
        intro: text,
        threeWays: z.object({
          title: text,
          hint: text,
          art: z.enum(['bottle', 'vial', 'ivbag', 'tablet']),
          order: text,
          methods: z.array(method).length(3),
          sense: z.object({ lead: text, rest: text }),
        }),
      }),
    ),
    tiles: z
      .array(
        z.object({
          key: slug,
          label: text,
          tip: text,
          icon: z.string().optional(),
          /** The practice page the tile opens, or null while it is coming soon. */
          activity: z.enum(practiceActivities).nullable(),
          /** A fixed page instead of a practice page (the worksheet). */
          href: z.string().startsWith('/learn/math/').optional(),
        }),
      )
      .length(8),
    scorecard: z.object({
      overall: z.number().int().min(0).max(100),
      overallState: z.enum(['strong', 'getting there', 'needs work']),
      summary: text,
      streak: z.number().int().min(0),
      problemsDone: z.number().int().min(0),
      skills: z
        .array(z.object({ name: text, percent: z.number().int().min(0).max(100).nullable() }))
        .min(1),
      nextUp: z.array(
        z.object({
          title: text,
          problems: z.number().int().positive(),
          minutes: z.number().int().positive(),
          module: slug,
          activity: z.enum(practiceActivities).nullable(),
        }),
      ),
      slips: z.array(z.object({ title: text, detail: text })),
    }),
    worksheet: z.object({
      title: text,
      subtitle: text,
      instructions: text,
      problems: z.array(z.object({ prompt: text, unit: z.string().max(20).optional(), setup: text, answer: text })).length(10),
      bonus: z.object({ title: text, prompt: text, unit: z.string().max(20), setup: text, answer: text }),
      keyNote: text,
    }),
    credits: z.object({
      art: z.array(z.object({ name: text, file: z.string().startsWith('/images/servier/math-objects/'), source: z.string().url() })).length(4),
    }),
  })
  .superRefine((course, context) => {
    const ids = course.modules.map((module) => module.id);
    if (new Set(ids).size !== ids.length) context.addIssue({ code: 'custom', message: 'module ids must be unique' });
    course.modules.forEach((module, index) => {
      if (module.number !== String(index + 1).padStart(2, '0')) {
        context.addIssue({ code: 'custom', message: `module ${module.id} is out of order: expected number ${String(index + 1).padStart(2, '0')}` });
      }
      if (module.done > module.lessons.length) {
        context.addIssue({ code: 'custom', message: `module ${module.id} has more lessons done than lessons` });
      }
    });
    const total = course.modules.reduce((sum, module) => sum + module.lessons.length, 0);
    if (total !== 50) context.addIssue({ code: 'custom', message: `the course has 50 lessons, found ${total}` });
    const here = course.modules.find((module) => module.id === course.current.module);
    if (!here) context.addIssue({ code: 'custom', message: 'current.module is not a module id' });
    else if (course.current.lesson > here.lessons.length) context.addIssue({ code: 'custom', message: 'current.lesson is past the module' });
    // The home page reads current.lesson and the module page reads module.done (lessonState): they must name the same lesson,
    // the first one after the finished ones, or the two pages show different "current" lessons.
    else if (course.current.lesson !== here.done + 1) {
      context.addIssue({ code: 'custom', message: `current.lesson (${course.current.lesson}) and ${here.id}.done (${here.done}) disagree: the current lesson must be done + 1` });
    }
    for (const page of course.modulePages) {
      if (!ids.includes(page.module)) context.addIssue({ code: 'custom', message: `module page for unknown module ${page.module}` });
    }
    for (const item of course.scorecard.nextUp) {
      if (!ids.includes(item.module)) context.addIssue({ code: 'custom', message: `next-up item points at unknown module ${item.module}` });
    }
  });

export type MathCourse = z.infer<typeof mathCourseSchema>;
export type MathModule = MathCourse['modules'][number];
