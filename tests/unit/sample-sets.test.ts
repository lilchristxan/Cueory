import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { SAMPLE_SETS, sampleSetFiles } from '../../scripts/content/sample-sets';
import { parse, serialize } from '../../src/study-set/json';
import type { StudySet } from '../../src/study-set/types';

const content = fileURLToPath(new URL('../../content', import.meta.url));
const checker = fileURLToPath(new URL('../../scripts/check-content.mjs', import.meta.url));
const folder = join(content, SAMPLE_SETS);
const made = sampleSetFiles(content);
const files = [...made];
const setOf = (name: string): StudySet => JSON.parse(made.get(name)!) as StudySet;

describe('the sample study sets', () => {
  it('are one file for each sample source, and nothing else', () => {
    expect(readdirSync(folder).sort()).toEqual([...made.keys()].sort());
    expect(new Set(files.flatMap(([name]) => setOf(name).items.map((item) => item.kind)))).toEqual(new Set(['term', 'cloze', 'sort', 'mcq', 'math', 'case']));
  });
  // If this fails, a sample changed: run `node scripts/build-sample-sets.mjs`.
  it.each(files)('%s is exactly what its source makes', (name, text) => {
    expect(readFileSync(join(folder, name)).equals(Buffer.from(text))).toBe(true);
  });
  it.each(files)('%s opens as a sample, with no warnings', (name, text) => {
    const result = parse(text);
    expect(result).toMatchObject({ ok: true, problems: [], set: { sample: true, author: { origin: 'cueory-sample' } } });
    if (result.ok) expect([`${result.set.id}.json`, serialize(result.set)]).toEqual([name, text]);
  });
});

/** The checker runs the same collection schema as the build. */
describe('a file that cannot be used', () => {
  let root = '';
  afterEach(() => rmSync(root, { recursive: true, force: true }));
  function check(set: unknown): string {
    root = mkdtempSync(join(tmpdir(), 'sample-sets-'));
    mkdirSync(join(root, 'study-sets'));
    writeFileSync(join(root, 'study-sets/broken.json'), JSON.stringify(set));
    try {
      return execFileSync(process.execPath, [checker, join(root, 'study-sets')], { encoding: 'utf8', stdio: 'pipe' });
    } catch (error) {
      return (error as { stdout: string }).stdout;
    }
  }
  it('is named, with the field to fix', () => {
    const set = setOf('set-cards-study-skills-01.json');
    Object.assign(set.items[1]!, { front: '' });
    expect(check(set)).toMatch(/1 problem to fix:\n {2}\S*broken\.json: item 2's front text: /);
  });
  it('is refused when it is not a sample, even if it is a good set', () => {
    const set = setOf('set-cards-study-skills-01.json');
    expect(check({ ...set, sample: false })).toMatch(/broken\.json: the sample: must be true: only sample study sets/);
  });
});
