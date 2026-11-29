import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  citationFor, functionFileKey, functionFilesForBuild, functionFor, functionsWithReferences, functionUrl, loadAnatomyFunctions,
  NOT_SUPPORTED, referenceRuns, shownSource, sourceHost, withReferences,
  type AnatomyFunctionFile, type AnatomyFunctionMap, type AnatomySources, type AnatomySourcesFile,
} from '../../src/islands/anatomyfunction';

const root = join(__dirname, '../..');
const functionDir = join(root, 'content/anatomy-function');
const visualsDir = join(root, 'content/visuals');

function readJson<T>(path: string): T {
  return JSON.parse(readFileSync(path, 'utf8')) as T;
}

const systemFiles = readdirSync(visualsDir).filter((name) => /^anatomy-[a-z0-9-]+\.json$/.test(name));
// fixture.json belongs to the browser tests' made-up shapes (tests/fixtures/anatomy-fixture.json), not to anatomy.
// sources.json is the reference list: one APA 7 reference per source page, not a body system.
const functionFiles = readdirSync(functionDir).filter((name) => name.endsWith('.json') && name !== 'fixture.json' && name !== 'sources.json');
const sourcesFile = readJson<AnatomySourcesFile>(join(functionDir, 'sources.json'));
const sources = sourcesFile.sources;
// Systems whose entries have not been checked against their source pages yet (AWAITING). Take a system's name out
// when its citations are added; the test below then holds every one of its entries to the rule.
const awaitingCitation: readonly string[] = ['skeleton-limbs', 'muscle', 'vessels'];

describe('anatomy function helpers', () => {
  it('reads the system key from a content path', () => {
    expect(functionFileKey('../../content/anatomy-function/skeleton-axial.json')).toBe('skeleton-axial');
    expect(functionFileKey('../../content/visuals/anatomy-heart.json')).toBeNull();
  });
  it('finds a structure\'s function only in its own system\'s map', () => {
    const maps = new Map<string, AnatomyFunctionMap>([['set-a', { T1: { text: 'test text', sources: ['https://example.org/a'] } }]]);
    expect(functionFor(maps, 'set-a', 'T1')?.text).toBe('test text');
    expect(functionFor(maps, 'set-b', 'T1')).toBeNull();
    expect(functionFor(maps, 'set-a', 'T2')).toBeNull();
  });
  it('treats blank text as missing', () => {
    const maps = new Map<string, AnatomyFunctionMap>([['set-a', { T1: { text: '  ', sources: [] } }]]);
    expect(functionFor(maps, 'set-a', 'T1')).toBeNull();
  });
  it('names a source by its host', () => {
    expect(sourceHost('https://www.ncbi.nlm.nih.gov/books/NBK1/')).toBe('ncbi.nlm.nih.gov');
    expect(sourceHost('not a url')).toBe('source');
  });
});

describe('citations', () => {
  const refs: AnatomySources = {
    'https://example.org/a': { apa7: 'Test Author. (n.d.). *Test title*. Test Site. https://example.org/a', checked: '2026-11-28' },
    'https://example.org/b': { apa7: 'Other Author. (n.d.). *Other title*. Test Site. https://example.org/b', checked: '2026-11-28' },
  };
  const file: AnatomyFunctionFile = {
    status: 'draft',
    functions: {
      T1: { text: 'test text', sources: ['https://example.org/a'], cite: [{ url: 'https://example.org/a', where: 'Test heading, paragraph 1', verified: 'claude' }] },
      T2: { text: 'test text', sources: ['https://example.org/b'], cite: [{ url: 'https://example.org/b', where: 'Test heading', verified: NOT_SUPPORTED, note: 'test note' }] },
      T3: { text: 'test text', sources: ['https://example.org/c'] },
    },
  };
  it('copies into a file only the references its checked citations use', () => {
    expect(withReferences(file, refs).references).toEqual({ 'https://example.org/a': refs['https://example.org/a'].apa7 });
    const none: AnatomyFunctionFile = { status: 'draft', functions: { T3: file.functions.T3 } };
    expect(withReferences(none, refs)).toBe(none);
  });
  it('gives each loaded citation its reference', () => {
    const loaded = functionsWithReferences(withReferences(file, refs));
    expect(loaded.T1.cite?.[0].apa7).toBe(refs['https://example.org/a'].apa7);
    expect(loaded.T2.cite?.[0].apa7).toBeUndefined();
    expect(functionsWithReferences(file)).toBe(file.functions);
  });
  it('shows the reference and where the fact is stated for a checked source', () => {
    const loaded = functionsWithReferences(withReferences(file, refs));
    expect(citationFor(loaded.T1, 'https://example.org/a')).toEqual({ apa7: refs['https://example.org/a'].apa7, where: 'Test heading, paragraph 1' });
  });
  it('shows no reference for a page that does not state the fact, an unchecked entry, or another page', () => {
    const loaded = functionsWithReferences(withReferences(file, refs));
    expect(citationFor(loaded.T2, 'https://example.org/b')).toBeNull();
    expect(citationFor(loaded.T3, 'https://example.org/c')).toBeNull();
    expect(citationFor(loaded.T1, 'https://example.org/b')).toBeNull();
    // A second checker's "not-supported" record for the same page wins over an earlier confirmation.
    const disputed = { ...loaded.T1, cite: [...(loaded.T1.cite ?? []), { url: 'https://example.org/a', where: 'Test heading', verified: NOT_SUPPORTED, note: 'test note' }] };
    expect(citationFor(disputed, 'https://example.org/a')).toBeNull();
  });
  it('links the icon to the first source with a checked citation, else to the first source', () => {
    const loaded = functionsWithReferences(withReferences(file, refs));
    const second = { ...loaded.T1, sources: ['https://example.org/c', 'https://example.org/a'] };
    expect(shownSource(second)).toBe('https://example.org/a');
    expect(shownSource(loaded.T2)).toBe('https://example.org/b');
    expect(shownSource(loaded.T3)).toBe('https://example.org/c');
    expect(shownSource({ text: 'test text', sources: [] })).toBeNull();
  });
  it('splits a reference into plain and italic runs', () => {
    expect(referenceRuns('Test Author. (n.d.). *Test title*. Test Site.')).toEqual([
      { text: 'Test Author. (n.d.). ', italic: false }, { text: 'Test title', italic: true }, { text: '. Test Site.', italic: false },
    ]);
    expect(referenceRuns('No italics here.')).toEqual([{ text: 'No italics here.', italic: false }]);
  });
  it('the build gives each file its references and never writes the reference list as a system', () => {
    const built = functionFilesForBuild({
      '../../content/anatomy-function/set-a.json': file,
      '../../content/anatomy-function/sources.json': { status: 'draft', sources: refs },
    }, new Set(), true);
    expect([...built.keys()]).toEqual(['set-a']);
    expect(built.get('set-a')?.references).toEqual({ 'https://example.org/a': refs['https://example.org/a'].apa7 });
  });
});

describe('which function files a build writes', () => {
  const file = (status: string): AnatomyFunctionFile => ({ status, functions: { T1: { text: 'test text', sources: ['https://example.org/a'] } } });
  const files = {
    '../../content/anatomy-function/set-a.json': file('draft'),
    '../../content/anatomy-function/set-b.json': file('approved'),
    '../../content/anatomy-function/set-c.json': file('approved'),
    '../../content/anatomy-function/fixture.json': file('approved'),
  };
  it('writes every file where drafts may show', () => {
    expect([...functionFilesForBuild(files, new Set(), true).keys()].sort()).toEqual(['fixture', 'set-a', 'set-b', 'set-c']);
  });
  it('writes only approved files for approved systems on the live site, and never the fixture', () => {
    expect([...functionFilesForBuild(files, new Set(['set-a', 'set-b', 'fixture']), false).keys()]).toEqual(['set-b']);
  });
});

describe('loading a system\'s function file', () => {
  it('fetches the built file once and reads its texts', async () => {
    let calls = 0;
    const fetcher = (async (url: string) => {
      calls += 1;
      expect(url).toBe('/preview/anatomy-function/test-load-a.json');
      return new Response(JSON.stringify({ status: 'draft', functions: { T1: { text: 'test text', sources: [] } } }));
    }) as typeof fetch;
    expect((await loadAnatomyFunctions('test-load-a', fetcher)).T1.text).toBe('test text');
    await loadAnatomyFunctions('test-load-a', fetcher);
    expect(calls).toBe(1);
  });
  it('gives nothing when the build wrote no file, and refuses odd keys', async () => {
    const fetcher = (async () => new Response('', { status: 404 })) as unknown as typeof fetch;
    expect(await loadAnatomyFunctions('test-load-b', fetcher)).toEqual({});
    expect(functionUrl('../x')).toBeNull();
  });
  it('tries again after a failed fetch', async () => {
    let calls = 0;
    const failing = (async () => { calls += 1; throw new Error('offline'); }) as unknown as typeof fetch;
    expect(await loadAnatomyFunctions('test-load-c', failing)).toEqual({});
    await loadAnatomyFunctions('test-load-c', failing);
    expect(calls).toBe(2);
  });
});

describe('anatomy function content', () => {
  it('has one file per body system and nothing else', () => {
    const systems = systemFiles.map((name) => name.replace(/^anatomy-|\.json$/g, '')).sort();
    expect(functionFiles.map((name) => name.replace(/\.json$/, '')).sort()).toEqual(systems);
  });

  for (const file of systemFiles) {
    const key = file.replace(/^anatomy-|\.json$/g, '');
    it(`covers every structure in ${key}, and only those, with sourced text`, () => {
      const labels = readJson<{ labels: { id: string }[] }>(join(visualsDir, file)).labels.map((label) => label.id);
      const record = readJson<AnatomyFunctionFile>(join(functionDir, `${key}.json`));
      expect(record.status).toBe('draft');
      const map = record.functions;
      expect(Object.keys(map).sort()).toEqual([...new Set(labels)].sort());
      for (const [id, entry] of Object.entries(map)) {
        expect(entry.text.trim().length, id).toBeGreaterThanOrEqual(30);
        expect(entry.text.length, id).toBeLessThanOrEqual(280);
        expect(entry.sources.length, id).toBeGreaterThan(0);
        for (const url of entry.sources) expect(url, id).toMatch(/^https:\/\/[^\s]+$/);
      }
    });
  }

  it('has an APA 7 reference for every source page, and no reference for a page nothing uses', () => {
    expect(sourcesFile.status).toBe('draft');
    const used = new Set<string>();
    for (const name of functionFiles) {
      for (const entry of Object.values(readJson<AnatomyFunctionFile>(join(functionDir, name)).functions)) {
        if (entry.cite) for (const url of entry.sources) used.add(url);
      }
    }
    for (const url of used) {
      expect(sources[url]?.apa7.trim(), url).toBeTruthy();
      expect(sources[url].checked, url).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    }
    for (const [url, source] of Object.entries(sources)) {
      expect(used.has(url), url).toBe(true);
      // APA 7 shape: a date in brackets (or "n.d."), and the page's address or the one it now lives at.
      expect(source.apa7, url).toMatch(/\((?:n\.d\.|\d{4}(?:, [A-Z][a-z]+ \d{1,2})?)\)\. /);
      expect(source.apa7, url).toMatch(/https:\/\/[^\s]+$/);
      expect(referenceRuns(source.apa7).filter((run) => run.italic).length, url).toBe(1);
    }
  });

  it('says where every entry\'s facts are stated, and counts the entries a source does not support', () => {
    let checked = 0;
    let notSupported = 0;
    const waiting: string[] = [];
    for (const name of functionFiles) {
      const key = name.replace(/\.json$/, '');
      const entries = Object.entries(readJson<AnatomyFunctionFile>(join(functionDir, name)).functions);
      if (awaitingCitation.includes(key)) {
        // A system is either wholly waiting or wholly cited.
        expect(entries.every(([, entry]) => !entry.cite), key).toBe(true);
        waiting.push(`${key} (${entries.length})`);
        continue;
      }
      for (const [id, entry] of entries) {
        const where = `${key} ${id}`;
        expect(entry.cite?.length ?? 0, where).toBeGreaterThan(0);
        for (const cite of entry.cite ?? []) {
          expect(entry.sources, where).toContain(cite.url);
          expect(sources[cite.url]?.apa7.trim(), where).toBeTruthy();
          expect(cite.where.trim().length, where).toBeGreaterThan(0);
          expect(cite.verified.trim().length, where).toBeGreaterThan(0);
          // A record that says the page does not state the fact must say what is missing; others carry no note.
          expect(Boolean(cite.note?.trim()), where).toBe(cite.verified === NOT_SUPPORTED);
        }
        checked += 1;
        if (entry.cite?.some((cite) => cite.verified === NOT_SUPPORTED)) notSupported += 1;
      }
    }
    // Reported, not failed: these entries wait for Christian to decide what to do with their text.
    console.info(`anatomy function citations: ${checked} entries checked, ${notSupported} with a fact their source does not state`
      + (waiting.length ? `; awaiting citation: ${waiting.join(', ')}` : ''));
    expect(checked).toBeGreaterThan(0);
  });
});
