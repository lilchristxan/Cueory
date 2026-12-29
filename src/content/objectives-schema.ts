import { z } from 'astro/zod';
import { bloomTiers } from '../lessons/module-path';

export const OBJECTIVE_BLOOM_LEVELS = bloomTiers;
export type ObjectiveBloomLevel = (typeof OBJECTIVE_BLOOM_LEVELS)[number];

export const objectiveIdSchema = z
  .string()
  .trim()
  .regex(/^[A-Za-z0-9]+(?:-[A-Za-z0-9]+)*$/, 'use letters, digits, and dashes only');

export const objectiveSchema = z.strictObject({
  id: objectiveIdSchema,
  module: z.string().trim().min(1, 'module cannot be empty'),
  bloom: z.enum(OBJECTIVE_BLOOM_LEVELS),
  wording: z.string().trim().min(1, 'wording cannot be empty'),
});

export const objectivesDocumentSchema = z
  .strictObject({
    status: z.enum(['sample', 'draft', 'in_review', 'published']),
    module: z.string().trim().min(1, 'module cannot be empty').optional(),
    objectives: z.array(objectiveSchema).min(1, 'needs at least 1 objective'),
  })
  .superRefine((doc, context) => {
    const seen = new Set<string>();
    for (const [index, objective] of doc.objectives.entries()) {
      if (seen.has(objective.id)) {
        context.addIssue({
          code: 'custom',
          path: ['objectives', index, 'id'],
          message: `duplicate objective id "${objective.id}"`,
        });
      }
      seen.add(objective.id);

      if (doc.module && objective.module !== doc.module) {
        context.addIssue({
          code: 'custom',
          path: ['objectives', index, 'module'],
          message: `objective "${objective.id}" belongs to module "${objective.module}", expected "${doc.module}"`,
        });
      }
    }
  });

export type Objective = z.infer<typeof objectiveSchema>;
export type ObjectivesDocument = z.infer<typeof objectivesDocumentSchema>;

/** Validate an objectives document and return human-readable problems. */
export function objectivesProblems(doc: unknown): string[] {
  const parsed = objectivesDocumentSchema.safeParse(doc);
  if (parsed.success) return [];
  return parsed.error.issues.map((issue) => {
    const where = issue.path.length ? issue.path.join('.') : 'root';
    return `${where}: ${issue.message}`;
  });
}
