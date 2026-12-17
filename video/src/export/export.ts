import type { BoardScene } from '../lib/scene.ts';

/**
 * Exporters: the same scene file that makes the video makes the study material, so nothing is retyped.
 * Pure functions that only rearrange what the scene holds. They add no teaching content.
 */

/** The clause shape of the site's lesson board (src/lessons/board.ts): the narrated words, one per line. */
export interface Clause { id: string; said: string; lo?: string }

/** Every narration line as a lesson-board clause, tagged with its step's objective when the step has one. */
export function toClauses(scene: BoardScene): Clause[] {
  return scene.steps.flatMap(step => step.lines.map(line => (step.lo ? { id: line.id, said: line.text, lo: step.lo } : { id: line.id, said: line.text })));
}

/** One study card per narration line, in order, for line-by-line review. The back is the next line, so the card asks "what comes next". */
export interface LineCard { id: string; front: string; back: string; step: string; lo?: string }

export function toLineCards(scene: BoardScene): LineCard[] {
  const lines = scene.steps.flatMap(step => step.lines.map(line => ({ line, step })));
  return lines.slice(0, -1).map(({ line, step }, i) => {
    const card: LineCard = { id: line.id, front: line.text, back: lines[i + 1].line.text, step: step.id };
    if (step.lo) card.lo = step.lo;
    return card;
  });
}

/**
 * A question skeleton for each worked step that has an unknown (the boxed, accent-ink answer): the given text the step
 * writes, and the answer it ends on. Structure only; a person writes the real question and checks the key.
 */
export interface QuestionSkeleton { id: string; step: string; lo: string | null; given: string[]; answer: string[] }

export function toQuestionSkeletons(scene: BoardScene): QuestionSkeleton[] {
  const out: QuestionSkeleton[] = [];
  for (const step of scene.steps) {
    const texts = step.items.flatMap(item => (item.kind === 'text' ? [item] : []));
    const answer = texts.filter(t => t.ink === 'unknown').map(t => t.text);
    if (answer.length === 0) continue;
    out.push({ id: `${scene.id}-${step.id}`, step: step.id, lo: step.lo ?? null, given: texts.filter(t => t.ink !== 'unknown').map(t => t.text), answer });
  }
  return out;
}
