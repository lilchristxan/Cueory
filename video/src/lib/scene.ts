import { z } from 'zod';

/**
 * A board scene file: a worked problem written step by step on the dark board, with narration lines the writing is
 * timed to. Positions are in a 1920 x 1080 design space; the renderer scales them to the output size.
 * The shape lines up with the site's lesson board (src/lessons/board.ts): each narration line becomes a clause and each
 * step carries the objective tags, see src/export/.
 */

export const inkSchema = z.enum(['white', 'unknown', 'units']);
export const sizeSchema = z.enum(['title', 'big', 'body', 'label']);

const at = z.object({
  /** Narration line id the item is tied to. */
  on: z.string().min(1),
  /** How far into that line (0 = as it starts, 1 = as it ends). */
  at: z.number().min(0).max(1).default(0),
});

const common = {
  ink: inkSchema.default('white'),
  ...at.shape,
  /** Seconds the stroke or writing takes. */
  dur: z.number().positive().max(10).default(0.8),
  /** Gone once this point of this line is reached; otherwise it stays until the step ends. */
  until: at.optional(),
};

export const textItem = z.object({
  kind: z.literal('text'),
  text: z.string().min(1),
  x: z.number(),
  y: z.number(),
  size: sizeSchema.default('body'),
  align: z.enum(['left', 'center', 'right']).default('left'),
  /** A box round the text, so colour is never the only signal for the unknown. */
  boxed: z.boolean().default(false),
  /** A strike through the text (cancelled units). */
  struck: z.boolean().default(false),
  ...common,
});
export const lineItem = z.object({
  kind: z.enum(['rule', 'arrow', 'cross', 'ring', 'check', 'approx']),
  /** rule and arrow: from (x, y) to (x2, y2). cross: the box x, y to x2, y2. ring: centre x, y with radii x2, y2. check: x, y and size x2. approx: the two wavy lines of the approximately-equal sign, from x, y with width x2 (Lato has no such glyph, so it is drawn). */
  x: z.number(),
  y: z.number(),
  x2: z.number(),
  y2: z.number().default(0),
  ...common,
});
export const cardItem = z.object({
  kind: z.literal('card'),
  text: z.string().min(1),
  ...common,
});

export const itemSchema = z.discriminatedUnion('kind', [textItem, lineItem, cardItem]);
export type BoardItem = z.infer<typeof itemSchema>;

export const lineSchema = z.object({
  id: z.string().regex(/^[a-z0-9-]+$/),
  /** The words shown in the captions, exactly as narrated. */
  text: z.string().min(1),
  /** What the voice is given when the plain text is read wrongly (a respelling). Captions still use `text`. */
  say: z.string().min(1).optional(),
  /** Silence after this line, in seconds, for "pause and try it". */
  pauseAfter: z.number().min(0).max(30).default(0),
});

export const stepSchema = z.object({
  id: z.string().regex(/^[a-z0-9-]+$/),
  /** The objective this step teaches, by id. Optional in samples. */
  lo: z.string().optional(),
  lines: z.array(lineSchema).min(1),
  items: z.array(itemSchema).default([]),
});

export const sceneSchema = z.object({
  id: z.string().regex(/^[a-z0-9-]+$/),
  title: z.string().min(1),
  status: z.enum(['sample', 'draft', 'approved']),
  template: z.literal('board'),
  steps: z.array(stepSchema).min(1),
});

export type BoardScene = z.infer<typeof sceneSchema>;
export type Step = BoardScene['steps'][number];
export type Line = Step['lines'][number];

/** Every problem in a scene beyond the shape: ids that repeat, items tied to a line that is not in their step. */
export function sceneProblems(scene: BoardScene): string[] {
  const problems: string[] = [];
  const seen = new Set<string>();
  const steps = new Set<string>();
  for (const step of scene.steps) {
    if (steps.has(step.id)) problems.push(`step "${step.id}" appears twice`);
    steps.add(step.id);
    const here = new Set(step.lines.map(l => l.id));
    for (const line of step.lines) {
      if (seen.has(line.id)) problems.push(`line "${line.id}" appears twice`);
      seen.add(line.id);
    }
    step.items.forEach((item, i) => {
      if (!here.has(item.on)) problems.push(`step "${step.id}" item ${i + 1} is tied to "${item.on}", which is not a line of that step`);
      if (item.until && !here.has(item.until.on)) problems.push(`step "${step.id}" item ${i + 1} ends at "${item.until.on}", which is not a line of that step`);
    });
  }
  return problems;
}

export function parseScene(raw: unknown): BoardScene {
  const scene = sceneSchema.parse(raw);
  const problems = sceneProblems(scene);
  if (problems.length > 0) throw new Error(problems.join('; '));
  return scene;
}
