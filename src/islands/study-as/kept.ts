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

/** The saved change to an item as it is made today, or undefined when it no longer fits or can no longer be studied. */
function fitting(change: Change, row: Review, mode: ModeId): StudyItem | undefined {
  const item = applyChange(change, row);
  return item && !faultOf(item, mode) ? item : undefined;
}

/** The form left open in this tool, on the item it belongs to. `now` is undefined when it no longer fits. */
export function draftIn({ review, mode }: Plan, kept: Kept): { row: Review; now: StudyItem | undefined } | undefined {
  const change = kept.drafts.get(mode.id);
  const row = change && review.find(({ item }) => item.id === change.was.id);
  return change && row && { row, now: applyChange(change, row) };
}

/** The changes that fit this plan, by item id, and how many items have one that no longer does. */
export function resolveKept(plan: Plan, kept: Kept): { edits: Map<string, StudyItem>; lost: number } {
  const edits = new Map<string, StudyItem>();
  const lost = new Set<string>();
  for (const row of plan.review) {
    const change = kept.edits.get(row.item.id);
    if (!change) continue;
    const item = fitting(change, row, plan.mode.id);
    if (item) edits.set(row.item.id, item);
    else lost.add(row.item.id);
  }
  const change = kept.drafts.get(plan.mode.id);
  const draft = draftIn(plan, kept);
  if (change && draft && !draft.now && !sameWords(change.was, change.now)) lost.add(draft.row.item.id);
  return { edits, lost: lost.size };
}

/** Drops the changes that no longer fit this plan, once the student has been told about them. */
export function forgetStale(plan: Plan, kept: Kept): void {
  for (const row of plan.review) {
    const change = kept.edits.get(row.item.id);
    if (change && !fitting(change, row, plan.mode.id)) kept.edits.delete(row.item.id);
  }
  const draft = draftIn(plan, kept);
  if (draft && !draft.now) kept.drafts.delete(plan.mode.id);
}
