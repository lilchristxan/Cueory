/**
 * Organizer sort lessons to and from a study set (docs/proposals/one-study-app.md, plan P4d). One organizer set is one
 * `sort` item: its groups, and its entries with the group each belongs to. Nothing is cut or repaired here.
 */
import { parseSet, type OrganizerSet } from '../../islands/organizer';
import type { SortItem, StudyItem, StudySet } from '../types';

/** An organizer file, as the `organizer` collection in src/content.config.ts reads it. */
export interface OrganizerFile extends OrganizerSet {
  lesson: string;
  status: 'sample';
}

/** The board keeps this word for the items not sorted yet, so no group can use it as its id. */
const TRAY = 'tray';

const isSort = (item: StudyItem): item is SortItem => item.kind === 'sort';
const record = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

export function organizerFileToSet(file: OrganizerFile, now: string): StudySet {
  const item: SortItem = {
    id: file.id, kind: 'sort', status: 'sample', tags: [], sourceIds: [], created: now, updated: now,
    groups: file.groups.map(({ id, name }) => ({ id, name })), entries: file.items.map(({ id, text, group }) => ({ id, text, group })),
  };
  return {
    format: 'cueory-study-set', version: 1, id: `set-sort-${file.id}`, title: file.title, description: '', language: 'en',
    created: now, updated: now, author: { name: '', origin: 'cueory-sample' }, sample: true,
    scope: { course: '', module: '', objectives: [] }, tags: [], sources: [], assets: [], items: [item],
    ext: { organizerFile: { id: file.id, lesson: file.lesson } },
  };
}

export interface OrganizerView {
  /** One for each `sort` item. Each takes the set's title, because a `sort` item has none of its own. */
  sorts: OrganizerSet[];
  /** Ids of the items the organizer cannot use: another kind, or a sort with text too long for the board. They stay in the set. */
  skipped: string[];
}

function toOrganizer(item: SortItem, title: string): OrganizerSet {
  const taken = new Set(item.groups.map((group) => group.id));
  let free = `${TRAY}-group`;
  for (let n = 2; taken.has(free); n += 1) free = `${TRAY}-group-${n}`;
  const groupId = (id: string): string => (id === TRAY ? free : id);
  return {
    id: item.id, title, groups: item.groups.map(({ id, name }) => ({ id: groupId(id), name })),
    items: item.entries.map(({ id, text, group }) => ({ id, text, group: groupId(group) })),
  };
}

/** True when the board itself accepts the set. A study set allows longer names and entries than the board does. */
function opens(sort: OrganizerSet): boolean {
  try {
    parseSet(sort);
    return true;
  } catch {
    return false;
  }
}

export function setToOrganizer(set: StudySet): OrganizerView {
  const view: OrganizerView = { sorts: [], skipped: [] };
  for (const item of set.items) {
    const sort = isSort(item) ? toOrganizer(item, set.title) : null;
    if (sort && opens(sort)) view.sorts.push(sort);
    else view.skipped.push(item.id);
  }
  return view;
}

/** The ids the `organizer` collection in src/content.config.ts allows. A study set also allows capitals and dots. */
const FILE_ID = /^[a-z0-9]+(-[a-z0-9]+)*$/;

/**
 * The organizer file a set was made from, with the set's present title, groups and entries. `skipped`
 * names the items it leaves out. Null when it did not come from one, or its sort is gone, is no longer a sample, or no
 * longer fits the board or the file.
 */
export function setToOrganizerFile(set: StudySet): { file: OrganizerFile; skipped: string[] } | null {
  const saved = set.ext?.organizerFile;
  if (!set.sample || !record(saved) || typeof saved.id !== 'string' || typeof saved.lesson !== 'string') return null;
  const sort = setToOrganizer(set).sorts.find((entry) => entry.id === saved.id);
  const isSample = set.items.some((item) => item.id === saved.id && item.status === 'sample');
  if (!sort || !isSample || ![...sort.groups, ...sort.items].every(({ id }) => FILE_ID.test(id))) return null;
  return {
    file: { id: sort.id, lesson: saved.lesson, status: 'sample', title: sort.title, groups: sort.groups, items: sort.items },
    skipped: set.items.filter((item) => item.id !== sort.id).map((item) => item.id),
  };
}
