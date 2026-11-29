import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { functionFileKey, functionFor, sourceHost, type AnatomyFunctionFile, type AnatomyFunctionMap } from '../../src/islands/anatomyfunction';

const root = join(__dirname, '../..');
const functionDir = join(root, 'content/anatomy-function');
const visualsDir = join(root, 'content/visuals');

function readJson<T>(path: string): T {
  return JSON.parse(readFileSync(path, 'utf8')) as T;
}

const systemFiles = readdirSync(visualsDir).filter((name) => /^anatomy-[a-z0-9-]+\.json$/.test(name));
// fixture.json belongs to the browser tests' made-up shapes (tests/fixtures/anatomy-fixture.json), not to anatomy.
const functionFiles = readdirSync(functionDir).filter((name) => name.endsWith('.json') && name !== 'fixture.json');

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
});
