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
  /** The student has been told that it does not fit the set as it is now. */
  told?: boolean;
}

export interface Kept {
  /** The tool chosen last. */
  picked?: ModeId;
  edits: Map<string, Change>;
  /** The form left open in each tool. */
  drafts: Map<ModeId, Change>;
}

export const newKept = (): Kept => ({ edits: new Map(), drafts: new Map() });

const sameWords = (a: StudyItem, b: StudyItem): boolean => JSON.stringify(a) === JSON.stringify(b);

/** An item left, or put back, as we made it is not a change. */
export function keepEdit(kept: Kept, { item, source }: Review, now: StudyItem): void {
  if (sameWords(item, now)) kept.edits.delete(item.id);
  else kept.edits.set(item.id, { source, was: item, now });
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

/** The form left open in this tool, on the item it belongs to. `now` is undefined when it no longer fits. */
export function draftIn({ review, mode }: Plan, kept: Kept): { row: Review; now: StudyItem | undefined } | undefined {
  const change = kept.drafts.get(mode.id);
  const row = change && review.find(({ item }) => item.id === change.was.id);
  return change && row && { row, now: applyChange(change, row) };
}

/**
 * The changes that fit this plan, by item id. `lost` counts the items with one that no longer fits, because the set has
 * changed, until the student has been told. `unfit` counts those this tool cannot use, though another one can.
 */
export function resolveKept(plan: Plan, kept: Kept): { edits: Map<string, StudyItem>; lost: number; unfit: number } {
  const edits = new Map<string, StudyItem>();
  const lost = new Set<string>();
  let unfit = 0;
  for (const row of plan.review) {
    const change = kept.edits.get(row.item.id);
    if (!change) continue;
    const item = applyChange(change, row);
    if (!item) {
      if (!change.told) lost.add(row.item.id);
    } else if (faultOf(item, plan.mode.id)) unfit += 1;
    else edits.set(row.item.id, item);
  }
  const change = kept.drafts.get(plan.mode.id);
  const draft = draftIn(plan, kept);
  if (change && draft && !draft.now && !sameWords(change.was, change.now)) lost.add(draft.row.item.id);
  return { edits, lost: lost.size, unfit };
}

/**
 * Once the student has been told: drops the changes whose own words have changed since. One that does not fit for another
 * reason stays, because it can fit again, in another tool or when the rest of the set is as it was.
 */
export function forgetStale(plan: Plan, kept: Kept): void {
  for (const row of plan.review) {
    const change = kept.edits.get(row.item.id);
    if (!change) continue;
    if (change.source !== row.source) kept.edits.delete(row.item.id);
    else if (!applyChange(change, row)) kept.edits.set(row.item.id, { ...change, told: true });
  }
  const draft = draftIn(plan, kept);
  if (draft && !draft.now) kept.drafts.delete(plan.mode.id);
}
