import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildSearchIndex, searchAllSystems, type IndexSystem } from '../../src/islands/anatomyallsearch';
import { withSynonyms } from '../../src/islands/anatomysynonyms';
import { parseUberon, buildSynonyms } from '../../scripts/build-anatomy-synonyms.mjs';
import type { AnatomySystem } from '../../src/islands/anatomylab';

// Names are BodyParts3D's own words from content/visuals; `also` is test data in the shape the generated synonym file
// has (the real names are generated from Uberon by scripts/build-anatomy-synonyms.mjs, never typed into the app).
const systems: IndexSystem[] = [
  {
    key: 'skeleton-axial',
    title: 'axial skeleton',
    structures: [
      { id: 'FMA7487', text: 'body of sternum', also: ['test breastbone'] },
      { id: 'FMA52748', text: 'mandible', also: ['mandibula'] },
      { id: 'FMA24475', text: 'left femur' },
      { id: 'FMA24474', text: 'right femur' },
      { id: 'FMA9', text: 'femur' },
    ],
  },
  {
    key: 'nervous',
    title: 'brain and spinal cord',
    structures: [
      { id: 'FMA62033', text: 'pineal body', also: ['pineal gland', 'Corpus Pineale'] },
      { id: 'FMA61993', text: 'midbrain', also: ['mesencephalon'] },
      { id: 'FMA1', text: 'left precentral gyrus' },
      { id: 'FMA2', text: 'pre-central test', also: [] },
    ],
  },
  { key: 'heart', title: 'heart', structures: [{ id: 'FMA7487', text: 'body of sternum' }, { id: 'FMA7101', text: 'heart' }] },
];
const index = buildSearchIndex(systems);
const ids = (query: string, options = {}) => searchAllSystems(index, query, options).map((hit) => hit.id);

describe('searchAllSystems', () => {
  it('finds a part that is in a system other than the current one, and names its system', () => {
    const [hit] = searchAllSystems(index, 'midbrain', { currentSystemKey: 'skeleton-axial' });
    expect(hit).toMatchObject({ id: 'FMA61993', systemKey: 'nervous', systemTitle: 'brain and spinal cord' });
  });

  it('finds a part by a related name and reports which one matched', () => {
    const [hit] = searchAllSystems(index, 'pineal gland');
    expect(hit).toMatchObject({ id: 'FMA62033', matchedAlias: 'pineal gland', rank: 4 });
    expect(ids('mesencephalon')).toEqual(['FMA61993']);
  });

  it('ignores case, accents, hyphens and word order', () => {
    expect(ids('MÍDBRAIN')).toEqual(ids('midbrain'));
    expect(ids('sternum body of')).toContain('FMA7487');
    expect(ids('pre-central')).toContain('FMA1');
    expect(ids('precentral')).toEqual(expect.arrayContaining(['FMA1', 'FMA2']));
    expect(ids('corpus-pineale')).toEqual(['FMA62033']);
  });

  it('ranks the exact name, then name prefix, then word matches, then related names, then substrings', () => {
    const list = buildSearchIndex([{
      key: 'k', title: 'k', structures: [
        { id: 'A1', text: 'long thing of femur' },
        { id: 'A2', text: 'zfemur', },
        { id: 'A3', text: 'femoral head', },
        { id: 'A4', text: 'head', also: ['femur head'] },
        { id: 'A5', text: 'femur' },
        { id: 'A6', text: 'femur shaft' },
      ],
    }]);
    const hits = searchAllSystems(list, 'femur').map((hit) => [hit.id, hit.rank]);
    expect(hits).toEqual([['A5', 1], ['A6', 2], ['A1', 3], ['A4', 5], ['A2', 6]]);
  });

  it('keeps left and right twins together, left first, and the current system first among equals', () => {
    expect(ids('femur')).toEqual(['FMA9', 'FMA24475', 'FMA24474']);
    const twice = buildSearchIndex([
      { key: 'a', title: 'a', structures: [{ id: 'X1', text: 'sample' }] },
      { key: 'b', title: 'b', structures: [{ id: 'X2', text: 'sample' }] },
    ]);
    expect(searchAllSystems(twice, 'sample', { currentSystemKey: 'b' })[0]!.id).toBe('X2');
  });

  it('lists a structure held by two systems once, under the current system when it is one of them', () => {
    expect(searchAllSystems(index, 'sternum').filter((hit) => hit.id === 'FMA7487')).toHaveLength(1);
    expect(searchAllSystems(index, 'sternum', { currentSystemKey: 'heart' })[0]!.systemKey).toBe('heart');
    expect(searchAllSystems(index, 'sternum', { currentSystemKey: 'nervous' })[0]!.systemKey).toBe('skeleton-axial');
  });

  it('returns nothing for an empty or unmatched query and honours the limit', () => {
    expect(ids('')).toEqual([]);
    expect(ids('  --  ')).toEqual([]);
    expect(ids('zzzz')).toEqual([]);
    expect(searchAllSystems(index, 'e', { limit: 2 }).length).toBeLessThanOrEqual(2);
  });

  it('matches the start of a source id', () => {
    expect(ids('fma 7487')).toEqual(['FMA7487']);
  });

  it('only searches the systems it was given, so a gated-out system never appears', () => {
    const gated = buildSearchIndex(systems.filter((s) => s.key !== 'nervous'));
    expect(searchAllSystems(gated, 'midbrain')).toEqual([]);
    expect(searchAllSystems(gated, 'pineal gland')).toEqual([]);
  });
});

describe('withSynonyms', () => {
  const base: AnatomySystem = {
    key: 'nervous', title: 'n', status: 'draft', model: { file: '/models/anatomy/nervous.glb', release: 'x' },
    structures: [{ id: 'FMA1', text: 'one', also: ['kept'] }, { id: 'FMA2', text: 'two' }],
  };

  it('adds names by id, keeps existing ones, and ignores ids the system does not list', () => {
    const [out] = withSynonyms([base], { synonyms: { FMA1: ['kept', 'added'], FMA999: ['stray'] } });
    expect(out!.structures[0]!.also).toEqual(['kept', 'added']);
    expect(out!.structures[1]!.also).toBeUndefined();
    expect(JSON.stringify(out)).not.toContain('stray');
    expect(base.structures[0]!.also).toEqual(['kept']);
  });
});

describe('the generated synonym file and its script', () => {
  const file = JSON.parse(readFileSync(new URL('../../content/anatomy-synonyms/uberon-fma-synonyms.json', import.meta.url), 'utf8')) as {
    _source: { licence: string; licenceUrl: string; url: string; version: string };
    synonyms: Record<string, string[]>;
  };

  it('states its source and licence, and holds only well-formed names', () => {
    expect(file._source.licence).toBe('CC BY 3.0');
    expect(file._source.licenceUrl).toBe('https://creativecommons.org/licenses/by/3.0/');
    expect(file._source.url).toContain('obophenotype/uberon');
    expect(file._source.version).toMatch(/uberon\/releases\/\d{4}-\d{2}-\d{2}/);
    for (const [id, names] of Object.entries(file.synonyms)) {
      expect(id).toMatch(/^FMA\d+$/);
      expect(names.length).toBeGreaterThan(0);
      expect(names.length).toBeLessThanOrEqual(12);
      for (const name of names) expect(name.trim()).toBe(name);
    }
  });

  it('keeps EXACT and RELATED synonyms, drops BROAD and NARROW, and matches by FMA id', () => {
    const obo = [
      'data-version: test', 'property_value: dcterms-license http://creativecommons.org/licenses/by/3.0/', '',
      '[Term]', 'id: UBERON:1', 'name: sternum',
      'synonym: "breastbone" RELATED [X:1]', 'synonym: "bigger thing" BROAD []', 'synonym: "smaller thing" NARROW []',
      'synonym: "sternum" EXACT []', 'synonym: "odd-1" EXACT []', 'xref: FMA:7485', '',
      '[Term]', 'id: UBERON:2', 'name: other', 'synonym: "unrelated" EXACT []', 'xref: FMA:1', '',
    ].join('\n');
    const parsed = parseUberon(obo);
    expect(parsed.license).toContain('by/3.0');
    expect(buildSynonyms(parsed.byFma, new Map([['FMA7485', 'Sternum']]))).toEqual({ FMA7485: ['breastbone'] });
  });
});
