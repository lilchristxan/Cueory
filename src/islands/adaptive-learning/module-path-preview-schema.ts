// Shape of the labeled sample module file (content/samples/preview). Server side only: the page checks it at build.
import { z } from 'astro/zod';
import { THINKING_LEVELS, TECHNIQUES } from './module-path';

const roles = ['practice', 'diagnostic', 'adaptive', 'exam'] as const;
export type SampleRole = (typeof roles)[number];

export const sampleItemSchema = z.object({
  id: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
  concept: z.string().min(1),
  level: z.enum(THINKING_LEVELS),
  technique: z.enum(TECHNIQUES),
  role: z.enum(roles),
  prompt: z.string().min(1),
  choices: z.array(z.string().min(1)).min(2).max(4),
  answer: z.number().int().min(0),
}).strict().refine((item) => item.answer < item.choices.length, 'answer must point at a choice');
export type SampleItem = z.infer<typeof sampleItemSchema>;

export const sampleModuleSchema = z.object({
  id: z.string().min(1),
  label: z.literal('sample'),
  status: z.literal('sample'),
  title: z.string().min(1),
  note: z.string().min(1),
  concepts: z.array(z.object({ id: z.string().min(1), title: z.string().min(1) }).strict()).min(1),
  items: z.array(sampleItemSchema).min(1),
}).strict().superRefine((module, ctx) => {
  const ids = new Set(module.concepts.map((concept) => concept.id));
  const seen = new Set<string>();
  module.items.forEach((item, index) => {
    if (!ids.has(item.concept)) ctx.addIssue({ code: 'custom', path: ['items', index, 'concept'], message: 'unknown concept' });
    if (seen.has(item.id)) ctx.addIssue({ code: 'custom', path: ['items', index, 'id'], message: 'duplicate item id' });
    seen.add(item.id);
  });
});
export type SampleModule = z.infer<typeof sampleModuleSchema>;
