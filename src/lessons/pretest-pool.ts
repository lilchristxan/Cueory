/**
 * Which questions a unit's pre-test may draw on. The one place to connect real items later.
 *
 * A pre-test needs, for each topic, an answer-free list of items with their lesson and thinking level (level-pretest.ts
 * PretestItem). Today the browser's public question path (publishedquestions.ts) carries no thinking level and no unit
 * grouping, and the Med-Surg practice pages do not yet save answers to the adaptive record, so no real unit has a pool:
 * every unit honestly reports "not enough questions yet". The labeled sample pool lives with the preview page only
 * (src/pages/preview/pre-test/sample.json.ts). When the approved, answer-free item inventory described in
 * docs/design/adaptive-learning.md ("Module path and course map") exists, return it here and add the unit route.
 */
import type { MapUnit } from '../islands/lessonmap';
import { availability, type PretestItem, type PretestTopic } from '../islands/adaptive-learning/level-pretest';

export function realPretestItems(_unit: MapUnit): PretestItem[] {
  return [];
}

/** The pre-test line a unit page shows: a plain statement while no pool exists, so nothing is promised that cannot run. */
export function pretestNote(unit: MapUnit): { available: boolean; text: string } {
  const topics: PretestTopic[] = unit.topics.map((topic) => ({ id: topic.id, title: topic.title, href: '' }));
  const { available } = availability(topics, realPretestItems(unit));
  return { available, text: available ? 'pre-test ready' : 'Pre-test: not enough questions for this unit yet.' };
}
