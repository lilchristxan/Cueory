/**
 * What a student changed in the items we filled in, kept in memory for as long as the builder is open, so that closing
 * the switcher, choosing another tool or coming back from studying loses nothing (never stored: D-210).
 *
 * A change belongs to the words it was made from. When those have changed since, it is not applied, and it is counted so
 * the dialog can say so.
 */
import type { McqItem, SortItem, StudyItem } from '../../study-set/types';
import { faultOf, type ModeId, type Plan, type Review } from './plan';

export interface Change {
  /** What the student's own set said, as text (`Review.source`). */
  source: string;
  was: StudyItem;
  now: StudyItem;
}

export interface Kept {
  /** The tool chosen last. */
  picked?: ModeId;
  edits: Map<string, Change>;
  /** The form left open in each tool. */
  drafts: Map<ModeId, Change>;
}

export const newKept = (): Kept => ({ edits: new Map(), drafts: new Map() });

export function keepEdit(kept: Kept, { item, source }: Review, now: StudyItem): void {
  kept.edits.set(item.id, { source, was: item, now });
}

/**
 * `change` put on the item as it is made today, or undefined when it no longer fits. A question's wrong choices come from
 * the rest of the set, so only the words the student changed are carried: an old wrong choice could be a right answer now.
 */
export function applyChange({ source, was, now }: Change, review: Review): StudyItem | undefined {
  if (review.source !== source) return undefined;
  const { item } = review;
  if (item.kind === 'sort') return { ...item, groups: (now as SortItem).groups, entries: (now as SortItem).entries };
  if (item.kind !== 'mcq') return { ...now, created: item.created, updated: item.updated };
  const [fresh, before, after] = [item as McqItem, was as McqItem, now as McqItem];
  const choices = fresh.choices.map((choice) => ({ ...choice }));
  for (const [i, choice] of before.choices.entries()) {
    const { text } = after.choices[i]!;
    if (text === choice.text) continue;
    const at = fresh.choices.findIndex((each) => each.text === choice.text);
    if (at < 0) return undefined;
    choices[at]!.text = text;
  }
  return { ...fresh, stem: after.stem, choices };
}

/** The saved changes that fit this plan, by item id, and how many there are that no longer do. */
export function resolveKept({ review, mode }: Plan, kept: Kept): { edits: Map<string, StudyItem>; lost: number } {
  const edits = new Map<string, StudyItem>();
  let lost = 0;
  for (const row of review) {
    const change = kept.edits.get(row.item.id);
    if (!change) continue;
    const item = applyChange(change, row);
    if (item && !faultOf(item, mode.id)) edits.set(row.item.id, item);
    else lost += 1;
  }
  return { edits, lost };
}
