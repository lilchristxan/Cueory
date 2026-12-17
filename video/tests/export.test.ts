import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseScene } from '../src/lib/scene.ts';
import { toClauses, toLineCards, toQuestionSkeletons } from '../src/export/export.ts';

const scene = parseScene(JSON.parse(readFileSync(new URL('../fixtures/sample-board.scene.json', import.meta.url), 'utf8')));

describe('exporters', () => {
  it('turns every narration line into a clause, keeping the words exactly', () => {
    const clauses = toClauses(scene);
    expect(clauses.map(c => c.said)).toEqual(scene.steps.flatMap(s => s.lines.map(l => l.text)));
    expect(clauses.every(c => !('lo' in c))).toBe(true);
  });
  it('tags clauses and cards with the step objective', () => {
    const tagged = structuredClone(scene);
    tagged.steps[0].lo = 'sample-objective';
    expect(toClauses(tagged)[0].lo).toBe('sample-objective');
    expect(toLineCards(tagged)[0].lo).toBe('sample-objective');
  });
  it('makes line cards that ask for the next line', () => {
    const cards = toLineCards(scene);
    expect(cards).toHaveLength(3);
    expect(cards[0].back).toBe(scene.steps[0].lines[1].text);
    expect(cards[1].back).toBe(scene.steps[1].lines[0].text);
  });
  it('makes a skeleton for each step with an unknown, structure only', () => {
    const skeletons = toQuestionSkeletons(scene);
    expect(skeletons.map(s => s.step)).toEqual(['step-1', 'step-2']);
    expect(skeletons[0]).toEqual({ id: 'sample-board-step-1', step: 'step-1', lo: null, given: ['Sample title', '3 + 4'], answer: ['= 7'] });
  });
});
