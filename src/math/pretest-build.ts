/**
 * Build time only: the pre-test's questions from the practice items that already exist in content/samples/math-practice.json
 * (one item per practice activity today, so every module asks fewer than 20). The course page and the pre-test page call
 * this with the same units, so the card's question count is the count the test asks. Ids only here; the page passes the
 * items themselves to the island.
 */
import practice from '../../content/samples/math-practice.json';
import { samplePretest, type PretestQuestion, type PretestUnit } from './pretest';

/** The ids of the items each practice activity offers. */
export function pretestItems(): Record<string, string[]> {
  const items: Record<string, string[]> = {};
  for (const [activity, problem] of Object.entries(practice.problems as Record<string, { id: string }>)) items[activity] = [problem.id];
  return items;
}

export const pretestQuestions = (units: readonly PretestUnit[]): PretestQuestion[] => samplePretest(units, pretestItems());
