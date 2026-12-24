import { describe, expect, it } from 'vitest';
import { parseSet, startOrganizer } from '../../src/islands/organizer';
import { organizerFileToSet, setToOrganizer, setToOrganizerFile, type OrganizerFile } from '../../src/study-set/adapters/organizer';
import type { SortItem, StudySet, TermItem } from '../../src/study-set/types';
import { validate } from '../../src/study-set/validate';

const now = '2026-12-18T17:00:00Z';
const files = Object.entries(import.meta.glob<OrganizerFile>('../../content/organizer/*.json', { eager: true, import: 'default' }));
const viaFile = (set: StudySet): StudySet => JSON.parse(JSON.stringify(set)) as StudySet;
const sampleSet = (): StudySet => structuredClone(organizerFileToSet(files[0]![1], now));
const sortOf = (set: StudySet): SortItem => set.items.find((item) => item.kind === 'sort') as SortItem;
const card: TermItem = { id: 'card-1', kind: 'term', status: 'sample', tags: [], sourceIds: [], created: now, updated: now, front: 'whisk', back: 'adds air' };

describe('organizer files', () => {
  it('finds the samples', () => expect(files.length).toBeGreaterThan(0));
  it.each(files)('%s becomes a valid sample set and comes back unchanged', (_, file) => {
    const set = organizerFileToSet(file, now);
    expect(validate(set)).toEqual([]);
    expect([set.title, set.sample, set.items.length]).toEqual([file.title, true, 1]);
    expect(sortOf(set)).toMatchObject({ id: file.id, groups: file.groups, entries: file.items });
    expect(setToOrganizerFile(viaFile(set))).toStrictEqual({ file, skipped: [] });
  });
  it.each(files)('%s plays on the organizer board', (_, file) => {
    const { sorts, skipped } = setToOrganizer(viaFile(organizerFileToSet(file, now)));
    expect(skipped).toEqual([]);
    expect(sorts.map(parseSet)).toEqual([parseSet(file)]);
    expect(startOrganizer(sorts[0]!, 3)).toEqual(startOrganizer(file, 3));
  });
  it('is null for a set that did not come from a file, is no longer a sample, or lost its sort', () => {
    const set = sampleSet();
    for (const status of ['draft', 'published'] as const) expect(setToOrganizerFile({ ...set, items: [{ ...sortOf(set), status }] })).toBeNull();
    expect(setToOrganizerFile({ ...set, sample: false })).toBeNull();
    expect(setToOrganizerFile({ ...set, items: [card] })).toBeNull();
    for (const ext of [undefined, {}, { organizerFile: null }, { organizerFile: { id: 'x' } }]) expect(setToOrganizerFile({ ...set, ext })).toBeNull();
  });
});

describe('sets with sort items', () => {
  it('gives one board for each sort and names the items it cannot use', () => {
    const set = sampleSet();
    set.items.push({ ...sortOf(set), id: 'second' }, card);
    const { sorts, skipped } = setToOrganizer(set);
    expect(sorts.map((sort) => [sort.id, sort.title])).toEqual([[files[0]![1].id, set.title], ['second', set.title]]);
    expect(skipped).toEqual(['card-1']);
    expect(setToOrganizerFile(set)).toEqual({ file: files[0]![1], skipped: ['second', 'card-1'] });
  });
  it.each([
    ['an entry over 1,000 characters', (sort: SortItem) => { sort.entries[0]!.text = 'x'.repeat(1001); }],
    ['a group name over 200 characters', (sort: SortItem) => { sort.groups[0]!.name = 'x'.repeat(201); }],
  ])('names a sort the board cannot open: %s', (_, change) => {
    const set = sampleSet();
    change(sortOf(set));
    expect(validate(set)).toEqual([]);
    expect(setToOrganizer(set)).toEqual({ sorts: [], skipped: [files[0]![1].id] });
    expect(setToOrganizerFile(set)).toBeNull();
  });
  it('writes no file for an id the file may not hold, though the board plays it', () => {
    const set = sampleSet();
    sortOf(set).entries[0]!.id = 'Entry.1';
    expect(validate(set)).toEqual([]);
    expect(setToOrganizer(set).skipped).toEqual([]);
    expect(setToOrganizerFile(set)).toBeNull();
  });
  it('renames a group called "tray", which the board keeps for unsorted items', () => {
    const set = sampleSet();
    const sort = sortOf(set);
    const [first, second] = sort.groups.map((group) => group.id);
    const rename = (id: string) => (id === first ? 'tray' : id === second ? 'tray-group' : id);
    sort.groups.forEach((group) => { group.id = rename(group.id); });
    sort.entries.forEach((entry) => { entry.group = rename(entry.group); });
    expect(validate(set)).toEqual([]);
    const [board] = setToOrganizer(set).sorts;
    expect(parseSet(board).groups.map((group) => group.id)).toEqual(['tray-group-2', 'tray-group', files[0]![1].groups[2]!.id]);
    const sizes = (entries: Array<{ group: string }>, groups: Array<{ id: string }>) => groups.map(({ id }) => entries.filter((entry) => entry.group === id).length);
    expect(sizes(board!.items, board!.groups)).toEqual(sizes(sort.entries, sort.groups));
  });
});
