import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  baselineFrom, buildScorecard, chanceRight, guesserPassRate, levers, makeLearner, MASTERED_RANK, rankOf, rate, renderDocument, runCohort,
  type SimItem,
} from '../../src/islands/adaptive-learning/pretest-accuracy';
import { seededRandom } from '../../src/islands/adaptive-learning/level-pretest';

// Synthetic learners and items only. Every probability is an unverified modelling assumption (see the document).
const card = buildScorecard();
const baseline = JSON.parse(readFileSync('tests/unit/fixtures/pretest-accuracy-baseline.json', 'utf8')) as ReturnType<typeof baselineFrom>;
const TOLERANCE = 0.005;

describe('pre-test accuracy ratchet', () => {
  it('false "already solid" does not rise above the baseline', () => {
    expect(card.headline.falseSolid).toBeLessThanOrEqual(baseline.falseSolid + TOLERANCE);
  });
  it('agreement with the true level does not fall below the baseline', () => {
    expect(card.headline.agreement).toBeGreaterThanOrEqual(baseline.agreement - TOLERANCE);
  });
  it('topics wrongly cleared by the end (after follow-up practice) do not rise above the baseline', () => {
    expect(card.headline.endFalseCleared ?? 1).toBeLessThanOrEqual(baseline.endFalseCleared + TOLERANCE);
  });
  it('the baseline was made with the same number of seeds, so the comparison is like for like', () => {
    expect(baseline.seeds).toBe(card.cohort.config.seeds);
  });
  it('the document quotes the current numbers (regenerate with `npm run accuracy`)', () => {
    const doc = readFileSync('docs/learning/pretest-accuracy.md', 'utf8');
    const date = /^Date: (.*)$/m.exec(doc)?.[1] ?? '';
    expect(doc).toBe(renderDocument(card, date));
  });
});

describe('the simulation itself', () => {
  it('is reproducible', () => {
    const a = runCohort({ seeds: 5 });
    const b = runCohort({ seeds: 5 });
    expect(a).toEqual(b);
  });
  it('uses the engine scale: understand is 2, apply is 3, and apply is the mastered level', () => {
    expect(rankOf('understand')).toBe(2);
    expect(rankOf('apply')).toBe(3);
    expect(MASTERED_RANK).toBe(3);
  });
  it('a learner at the level beats guessing, and a blind guesser matches 1 / options', () => {
    const item: SimItem = { id: 'x', topic: 't1', lesson: 't1-l0', level: 'apply', options: 4, quality: 1 };
    const expert = makeLearner('mastered', 1, seededRandom('a'));
    const guesser = makeLearner('pure guesser', 1, seededRandom('a'));
    expect(chanceRight(expert, 0, item)).toBeGreaterThan(0.9);
    expect(chanceRight(guesser, 0, item)).toBeCloseTo(0.25, 10);
    expect(chanceRight(expert, 0, { ...item, quality: 0.3 })).toBeLessThan(chanceRight(expert, 0, item));
  });
  it('covers every learner kind and counts denominators', () => {
    expect(card.cohort.profiles).toHaveLength(6);
    const mastered = card.cohort.profiles.find((p) => p.kind === 'mastered')!;
    expect(mastered.falseSolid.of).toBe(0);
    expect(mastered.falseLearn.of).toBe(mastered.learners * card.cohort.config.topics);
    const total = card.cohort.profiles.reduce((sum, p) => sum + p.agreement.of, 0);
    expect(card.cohort.overall.agreement.of).toBe(total);
  });
  it('a pure guesser rarely passes, and a learner who knows nothing is not told to skip', () => {
    expect(guesserPassRate(card.cohort)).toBeLessThanOrEqual(0.008);
    expect(rate(card.cohort.profiles.find((p) => p.kind === 'knows nothing')!.falseSolid)).toBeLessThan(0.05);
  });
  it('sweeps pool size and options, and ranks levers', () => {
    expect(card.sweep.map((r) => `${r.itemsPerLevel}/${r.options}`)).toEqual(['2/3', '4/3', '6/3', '8/3', '2/4', '4/4', '6/4', '8/4']);
    const ranked = levers(card);
    expect(ranked).toHaveLength(4);
    expect(ranked[0]!.effect).toBeGreaterThanOrEqual(ranked[3]!.effect);
  });
});
