import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Deck } from '../../src/islands/flashcards/deck';
import * as planMod from '../../src/islands/study-as/plan';

const read = (rel: string) => readFileSync(join(process.cwd(), rel), 'utf-8');
const NOW = '2026-12-24T08:00:00Z';

const deckOf = (...pairs: Array<[string, string]>): planMod.Source => ({
  tool: 'cards',
  deck: {
    title: 'Neutral words',
    cards: pairs.map(([front, back], i) => ({ id: `card-${i + 1}`, front, back })),
    nextId: pairs.length + 1,
  } satisfies Deck,
});

describe('say why nothing happened (Worker 4, #1694 items 1 and 4)', () => {
  it('reuses plan.ts reasons in unavailableReason when Study is unavailable', () => {
    const fn = (planMod as Record<string, unknown>).unavailableReason as ((plan: planMod.Plan) => string | undefined) | undefined;
    expect(typeof fn).toBe('function');

    // 2 cards cannot become a Practice quiz (needs at least 4 cards)
    const twoCards = planMod.openSource(deckOf(['apple', 'fruit'], ['red', 'color']), 'set-1', NOW);
    const quizPlan = planMod.planFor(twoCards, 'quiz');
    expect(quizPlan.set.items).toHaveLength(0);
    const quizReason = fn!(quizPlan);
    expect(quizReason).toBeTruthy();
    expect(quizReason).toBe(quizPlan.refused[0]!.reason);

    // 3 cards cannot become an Organizer sort (needs 4 to 12 cards)
    const threeCards = planMod.openSource(deckOf(['France', 'Paris'], ['Japan', 'Tokyo'], ['Peru', 'Lima']), 'set-2', NOW);
    const orgPlan = planMod.planFor(threeCards, 'organizer');
    expect(orgPlan.set.items).toHaveLength(0);
    expect(fn!(orgPlan)).toBe(orgPlan.refused[0]!.reason);

    // Ready set returns undefined
    const fourCards = planMod.openSource(
      deckOf(['France', 'Paris'], ['Japan', 'Tokyo'], ['Peru', 'Lima'], ['Kenya', 'Nairobi']),
      'set-3',
      NOW,
    );
    expect(fn!(planMod.planFor(fourCards, 'quiz'))).toBeUndefined();
  });

  it('shows and announces the unavailable reason next to Study in StudyAs.tsx', () => {
    const src = read('src/islands/study-as/StudyAs.tsx');
    expect(src).toContain('unavailableReason');
    expect(src).toContain('data-testid="study-as-unavailable"');
    expect(src).toContain('aria-describedby');
  });

  it('announces empty-quiz errors visibly and aloud in PracticeQuizApp.tsx', () => {
    const src = read('src/islands/practicequiz/PracticeQuizApp.tsx');
    expect(src).toContain('key={problemCount}');
    expect(src).toContain('role="alert"');
  });

  it('refuses empty CSV download and empty Print with a visible and spoken message in FillInApp.tsx', () => {
    const src = read('src/islands/fillin/FillInApp.tsx');
    expect(src).toContain("Add a line first.");
    expect(src).toMatch(/if\s*\(filled\.length\s*===\s*0\)/);
  });

  it('shows and announces a message instead of staying silent on empty actions in FlashcardsApp.tsx', () => {
    const src = read('src/islands/flashcards/FlashcardsApp.tsx');
    expect(src).toContain("Add a card first.");
    expect(src).toContain('data-testid="flashcards-problem"');
    expect(src).toContain('role="alert"');
  });
});
