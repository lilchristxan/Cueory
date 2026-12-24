import { describe, expect, it } from 'vitest';
import { parseItems, sentenceParts } from '../../src/islands/fillin';
import { fromCsv, toCsv } from '../../src/islands/fillin/csv';
import { addAlt, applyEdit, parseLine, type Line } from '../../src/islands/fillin/model';
import {
  fillInFileToSet, linesToSet, setToFillInFile, setToFillInItems, setToLines, type FillInFile,
} from '../../src/study-set/adapters/fill-in';
import type { ClozeItem, StudySet, TermItem } from '../../src/study-set/types';
import { validate } from '../../src/study-set/validate';

const now = '2026-12-18T17:00:00Z';
const info = { id: 'set-fill-in-test', now };
const files = Object.entries(import.meta.glob<FillInFile>('../../content/fill-in/*.json', { eager: true, import: 'default' }));
const viaFile = (set: StudySet): StudySet => JSON.parse(JSON.stringify(set)) as StudySet;
const lines = (...raw: string[]): Line[] => raw.map((text, i) => parseLine(text, `fi-${i + 1}`));
const cloze = (id: string, text: string, distractors: string[] = []): ClozeItem =>
  ({ id, kind: 'cloze', status: 'draft', tags: [], sourceIds: [], created: now, updated: now, text, distractors });
const sampleCloze = (...args: Parameters<typeof cloze>): ClozeItem => ({ ...cloze(...args), status: 'sample' });
const card: TermItem = { id: 'card-1', kind: 'term', status: 'draft', tags: [], sourceIds: [], created: now, updated: now, front: 'whisk', back: 'adds air' };
const setOf = (...items: StudySet['items']): StudySet => ({ ...linesToSet({ title: 'Mixed', lines: [] }, info), items });

describe('lesson fill-in files', () => {
  it('finds the samples', () => expect(files.length).toBeGreaterThan(0));
  it.each(files)('%s becomes a valid sample set and comes back unchanged', (_, file) => {
    const { set, leftOut } = fillInFileToSet(file, now);
    expect(leftOut).toEqual([]);
    expect(validate(set)).toEqual([]);
    expect(set.sample).toBe(true);
    expect(set.items.map((item) => [item.id, item.kind, item.status, (item as ClozeItem).text])).toEqual(file.items.map((item) => [item.id, 'cloze', 'sample', item.sentence]));
    expect(setToFillInFile(viaFile(set))).toStrictEqual({ file, skipped: [] });
  });
  it.each(files)('%s opens in the builder', (_, file) => {
    const view = setToLines(fillInFileToSet(file, now).set);
    expect(view).toMatchObject({ skipped: [], withDistractors: [], changed: [] });
    expect(view.lines).toEqual(file.items.map((item) => parseLine(item.sentence, item.id)));
  });
  it('keeps the wrong choices of a dropdown', () => {
    const file: FillInFile = { ...files[0]![1], items: [{ id: 'honey', sentence: 'Bees make [[honey]].', distractors: ['wax', 'milk'] }] };
    const { set } = fillInFileToSet(file, now);
    expect((set.items[0] as ClozeItem).distractors).toEqual(['wax', 'milk']);
    expect(validate(set)).toEqual([]);
    expect(setToFillInFile(viaFile(set))).toStrictEqual({ file, skipped: [] });
    expect(setToLines(set).withDistractors).toEqual(['honey']);
  });
  it('names an answer that would mean something else in a study set', () => {
    const file: FillInFile = { ...files[0]![1], items: [{ id: 'bar', sentence: 'Press [[a|b]].' }, { id: 'bracket', sentence: 'Press [[a]b]].' }, { id: 'ok', sentence: 'Press [[a]].' }] };
    const { set, leftOut } = fillInFileToSet(file, now);
    expect(leftOut).toEqual(['bar', 'bracket']);
    expect(set.items.map((item) => item.id)).toEqual(['ok']);
    expect(validate(set)).toEqual([]);
  });
  it('names an item with more wrong choices than a study set holds', () => {
    const distractors = Array.from({ length: 9 }, (_, i) => `word ${i}`);
    const { set, leftOut } = fillInFileToSet({ ...files[0]![1], items: [{ id: 'nine', sentence: 'A [[pear]].', distractors }, { id: 'eight', sentence: 'A [[pear]].', distractors: distractors.slice(1) }] }, now);
    expect(leftOut).toEqual(['nine']);
    expect(validate(set)).toEqual([]);
  });
  it('is null for a set that did not come from a file, or is no longer a sample', () => {
    const { set } = fillInFileToSet(files[0]![1], now);
    expect(setToFillInFile({ ...set, sample: false })).toBeNull();
    for (const ext of [undefined, {}, { fillInFile: 3 }, { fillInFile: { id: 'x' } }]) expect(setToFillInFile({ ...set, ext })).toBeNull();
  });
});

describe('writing a fill-in file after edits', () => {
  it('leaves out, by name, what the file may not hold, though the board can play it', () => {
    const { set } = fillInFileToSet(files[0]![1], now);
    const before = set.items.map(({ id }) => id);
    set.items.unshift(sampleCloze('long', `[[pear]] ${'x'.repeat(400)}`), sampleCloze('Capital.1', 'A [[pear]].'), cloze('draft', 'A [[pear]].'), { ...cloze('live', 'A [[pear]].'), status: 'published' });
    expect(validate(set)).toEqual([]);
    expect(setToFillInItems(set).skipped).toEqual([]);
    const written = setToFillInFile(set)!;
    expect(written.skipped).toEqual(['long', 'Capital.1', 'draft', 'live']);
    expect(written.file.items.map(({ id }) => id)).toEqual(before);
  });
  it('holds at most 30 items and at least one', () => {
    const { set } = fillInFileToSet(files[0]![1], now);
    const many = Array.from({ length: 32 }, (_, i) => sampleCloze(`item-${i}`, 'A [[pear]].'));
    const written = setToFillInFile({ ...set, items: many })!;
    expect(written.file.items).toHaveLength(30);
    expect(written.skipped).toEqual(['item-30', 'item-31']);
    expect(setToFillInFile({ ...set, items: [] })).toBeNull();
  });
});

describe('the lesson board', () => {
  it('gets only items it can play, and the others are named', () => {
    const set = setOf(
      cloze('one', 'A [[pear]] is a fruit.', ['chair']), cloze('two', '[[Pears]] and [[plums]].'), cloze('alts', 'Until [[frothy|foamy]].'),
      cloze('stray', 'A [[pear]] and [[ left open.'), card,
    );
    const { items, skipped } = setToFillInItems(set);
    expect(items).toEqual([{ id: 'one', sentence: 'A [[pear]] is a fruit.', distractors: ['chair'] }]);
    expect(skipped).toEqual(['two', 'alts', 'stray', 'card-1']);
    expect(parseItems(items)).toEqual(items);
    expect(sentenceParts(items[0]!.sentence).answer).toBe('pear');
    const fromFile = setToFillInFile({ ...set, items: set.items.map((item) => ({ ...item, status: 'sample' as const })), sample: true, ext: { fillInFile: { id: 'a', lesson: 'b' } } })!;
    expect(fromFile).toEqual({ file: { id: 'a', lesson: 'b', status: 'sample', items }, skipped });
  });
});

describe('the fill-in builder', () => {
  const sample = (): Line[] => lines('Whisk the [[eggs]] until they are [[frothy|foamy|airy]].', 'Fold in the [[flour]].');
  it('writes these exact items, and an ordinary set has no ext', () => {
    const set = linesToSet({ title: 'Baking', lines: sample() }, info);
    expect(set.items).toStrictEqual([
      cloze('fi-1', 'Whisk the [[eggs]] until they are [[frothy|foamy|airy]].'), cloze('fi-2', 'Fold in the [[flour]].'),
    ]);
    expect('ext' in set).toBe(false);
    expect(validate(set)).toEqual([]);
  });
  it('comes back exactly: title, ids, many blanks and other accepted answers', () => {
    const before = { title: 'Baking', lines: sample() };
    const given = structuredClone(before);
    const view = setToLines(viaFile(linesToSet(given, info)));
    expect(view).toStrictEqual({ ...before, skipped: [], withDistractors: [], changed: [], damaged: [] });
    expect(given).toStrictEqual(before);
    expect(toCsv(view.lines)).toBe(toCsv(before.lines));
  });
  it('reads the same lines as the builder reads from its own CSV', () => {
    const made = fromCsv(toCsv(sample()));
    expect(setToLines(linesToSet({ title: 'Baking', lines: made }, info)).lines).toStrictEqual(made);
  });
  it('keeps lines that cannot be a cloze, each in its place, and the set stays valid', () => {
    const all = [
      ...lines('Step one', 'Whisk the [[eggs]].', 'Rest', 'Bake at [[350]].', 'Odd [[ ]] and [[oven]].'),
      addAlt(parseLine('Press [[enter]].', 'fi-6'), 1, 'enter]'), parseLine('The end', 'fi-7'),
    ];
    const set = linesToSet({ title: 'Baking', lines: all }, info);
    expect(set.items.map((item) => item.id)).toEqual(['fi-2', 'fi-4']);
    expect(validate(set)).toEqual([]);
    expect(setToLines(viaFile(set)).lines).toStrictEqual(all);
  });
  it('keeps a line whose blanks a study set would count differently', () => {
    const all = lines('Press [[enter]] or [[a]b]].', 'Press [[enter]].');
    const set = linesToSet({ title: 'Baking', lines: all }, info);
    expect(set.items.map((item) => item.id)).toEqual([all[1]!.id]);
    expect(setToLines(viaFile(set))).toMatchObject({ lines: all, changed: [] });
  });
  it('leaves out empty lines', () => {
    const set = linesToSet({ title: 'Baking', lines: [{ id: 'fi-9', segs: [] }, ...sample(), parseLine('   ', 'fi-8')] }, info);
    expect(set.items).toHaveLength(2);
    expect('ext' in set).toBe(false);
  });
  it('gives a set without a title one, and takes it off again', () => {
    const set = linesToSet({ title: ' ', lines: [] }, info);
    expect(set.title).toBe('New fill-in');
    expect(validate(set)).toEqual([]);
    expect(setToLines(set)).toEqual({ title: ' ', lines: [], skipped: [], withDistractors: [], changed: [], damaged: [] });
    expect(setToLines({ ...set, title: 'Baking' }).title).toBe('Baking');
  });
  it('does not cut a long line: the validator reports it', () => {
    const set = linesToSet({ title: 'Baking', lines: lines(`[[a]] ${'x'.repeat(500)}`) }, info);
    expect(validate(set).map((problem) => problem.code)).toEqual(['too-long']);
  });
  it('names the items whose text the builder would write differently', () => {
    const set = setOf(cloze('spaces', 'Use [[red  blue]].'), cloze('rows', 'One\n[[two]]'), cloze('twice', 'A [[pear|pear]].'), cloze('same', 'Two  spaces in [[text]] stay.'));
    expect(validate(set)).toEqual([]);
    expect(setToLines(set).changed).toEqual(['spaces', 'rows', 'twice']);
  });
  it('names the items whose blanks the builder finds in other places', () => {
    const set = setOf(cloze('two', 'Press [[enter]] or [[a]b]].'), cloze('none', 'x [[[[]] y'), cloze('same', 'Press [[enter]].'));
    expect(validate(set)).toEqual([]);
    expect(setToLines(set).changed).toEqual(['two', 'none']);
  });
  it('opens no more lines than the builder holds, and names the rest', () => {
    const set = setOf(...Array.from({ length: 301 }, (_, i) => cloze(`c-${i}`, 'A [[pear]].')));
    expect(validate(set)).toEqual([]);
    const { lines: open, skipped } = setToLines(set);
    expect(skipped).toEqual(['c-300']);
    expect(applyEdit(open, 'c-0', 'A [[plum]].', { maxLines: 300, maxLine: 500, next: false }).ok).toBe(true);
    const heading = { at: 0, id: 'top', segs: [{ kind: 'text', text: 'Fruit' }] };
    const withHeading = setToLines({ ...set, ext: { fillIn: { otherLines: [heading] } } });
    expect(withHeading.lines).toHaveLength(300);
    expect(withHeading.skipped).toEqual(['c-299', 'c-300']);
  });
  it('names the saved extra lines past the 300 it holds', () => {
    const otherLines = Array.from({ length: 301 }, (_, at) => ({ at, id: `h-${at}`, segs: [{ kind: 'text', text: 'Fruit' }] }));
    const view = setToLines({ ...setOf(cloze('one', 'A [[pear]].')), ext: { fillIn: { otherLines } } });
    expect(view.lines).toHaveLength(300);
    expect(view.skipped).toEqual(['one', 'h-300']);
  });
  it('names the items and the damaged extra lines it cannot use', () => {
    const set: StudySet = { ...setOf(card, cloze('one', 'A [[pear]].')), ext: { fillIn: { title: 3, otherLines: [null, { at: 0 }, { at: 0, id: 'x', segs: [{ kind: 'text' }] }, { at: -4, id: 'y', segs: [{ kind: 'text', text: 'First' }] }] } } };
    const view = setToLines(set);
    expect(view.skipped).toEqual(['card-1']);
    expect(view.lines.map((line) => line.id)).toEqual(['y', 'one']);
    expect(view.damaged).toEqual([{ place: 1, text: '' }, { place: 2, text: '' }, { place: 3, id: 'x', text: '' }]);
  });
  it('names a saved extra line with a damaged place, with the words it can still read', () => {
    const set = viaFile(linesToSet({ title: 'Baking', lines: [...lines('Step one', 'Whisk the [[eggs]].'), addAlt(parseLine('Press [[enter]].', 'fi-3'), 1, 'enter]')] }, info));
    const { otherLines } = set.ext!.fillIn as { otherLines: Array<{ at: unknown }> };
    otherLines[0]!.at = '0';
    otherLines[1]!.at = null;
    expect(validate(set)).toEqual([]);
    const view = setToLines(set);
    expect(view.lines.map((line) => line.id)).toEqual(['fi-2']);
    expect(view.damaged).toEqual([{ place: 1, id: 'fi-1', text: 'Step one' }, { place: 2, id: 'fi-3', text: 'Press enter.' }]);
    expect(setToLines({ ...set, ext: { fillIn: { otherLines: { at: 0 } } } }).damaged).toEqual([{ place: 1, text: '' }]);
  });
  it('gives a saved extra line its own id when an item or another line has it', () => {
    const heading = (at: number, id: string, text: string) => ({ at, id, segs: [{ kind: 'text', text }] });
    const otherLines = [heading(0, 'one', 'Fruit'), heading(2, 'top', 'Trees'), heading(3, 'top', 'Seeds'), heading(4, 'card-1', 'Tools'), heading(5, 'line-1', 'End')];
    const set: StudySet = { ...setOf(cloze('one', 'A [[pear]].'), card), ext: { fillIn: { otherLines } } };
    expect(validate(set)).toEqual([]);
    const { lines: open } = setToLines(set);
    expect(open.map((line) => line.id)).toEqual(['line-2', 'one', 'top', 'line-3', 'line-4', 'line-1']);
    const edited = applyEdit(open, 'line-2', 'Berries', { maxLines: 300, maxLine: 500, next: false });
    expect(edited.ok && edited.lines.map((line) => toCsv([line]).split('\r\n')[1])).toEqual(['Berries', 'A [[pear]].', 'Trees', 'Seeds', 'Tools', 'End']);
    expect(otherLines[0]!.id).toBe('one');
  });
});
