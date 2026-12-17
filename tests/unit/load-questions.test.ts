import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { run } from '../../scripts/load_questions';
import { isReleasable, primarySource, selectApproved, validateQuestion, type BankQuestion } from '../../scripts/load-questions/bank';
import { itemUuid } from '../../scripts/import-batch/plan';
import { FakeSupabase } from './fakesupabase';

// SAMPLE DATA ONLY: made-up, non-clinical placeholder questions. No real question text belongs in this repository.
const FAKE_KEY = ['sb', 'secret', 'FAKEfakeFAKEfake0123456789abcd'].join('_');
const STAGING = 'abcdefghijklmnopqrst';
const PROD = 'zyxwvutsrqponmlkjihg';
const ENV = { SUPABASE_URL: `https://${STAGING}.supabase.co`, SUPABASE_SERVICE_ROLE_KEY: FAKE_KEY, CUEORY_STAGING_PROJECT_REF: STAGING, CUEORY_PROD_PROJECT_REF: PROD };

function q(n: number, over: Partial<BankQuestion> = {}): BankQuestion {
  return {
    id: `s01-l01-q00${n}`, modules: ['s01'], objective: 'S01-L01 sample objective', stem: `SAMPLE: which of these is a fruit? (${n})`,
    choices: { A: 'SAMPLE apple', B: 'SAMPLE chair', C: 'SAMPLE cloud', D: 'SAMPLE spoon' }, correct: 'A',
    rationale: { correct: 'SAMPLE why', A: 'SAMPLE a', B: 'SAMPLE b', C: 'SAMPLE c', D: 'SAMPLE d' },
    difficulty: 1, level_fit: 'fits module', tachyyy_eligible: false,
    sources: [
      { apa7: 'Sample Author. (2020). Sample book. Example Press.', url: 'https://example.org/book/one', page: '1' },
      { apa7: 'Sample Press. (2021). Sample open book. SamplePress.', url: 'https://openstax.org/books/sample/pages/1', page: '10' },
      { apa7: 'Third, A. (2019). Third.', url: 'https://example.com/third', page: '' },
    ],
    written_by: 'writer-one', verified_by: 'checker-one', signed_off_by: ['writer-one', 'writer-two'], date: '2026-11-30', status: 'approved', ...over,
  };
}

const dirs: string[] = [];
afterEach(() => { for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }); });
function bank(files: Record<string, unknown[]>): string {
  const dir = mkdtempSync(join(tmpdir(), 'sample-bank-'));
  dirs.push(dir);
  mkdirSync(join(dir, 'modules/s01/questions'), { recursive: true });
  writeFileSync(join(dir, 'QUEUE.csv'), 'lesson_id,module,course,lesson_title,target_questions,status\nS01-L01,s01,Sample,"sample lesson",25,open\n');
  for (const [name, data] of Object.entries(files)) writeFileSync(join(dir, 'modules/s01/questions', `${name}.json`), JSON.stringify(data));
  return dir;
}
async function cli(args: string[], env: Record<string, string | undefined> = ENV, db = new FakeSupabase()) {
  const lines: string[] = [];
  let connects = 0;
  const code = await run(args, { env, out: l => lines.push(l), err: l => lines.push(l), connect: async () => { connects++; return db; } });
  return { code, out: lines.join('\n'), db, connects };
}

describe('selection', () => {
  it('needs approved + verified + two different signers + schema-valid', () => {
    expect(isReleasable(q(1))).toBe(true);
    expect(isReleasable(q(1, { status: 'draft' }))).toBe(false);
    expect(isReleasable(q(1, { verified_by: ' ' }))).toBe(false);
    expect(isReleasable(q(1, { signed_off_by: ['writer-one'] }))).toBe(false);
    expect(isReleasable(q(1, { signed_off_by: ['Writer-One', ' writer-one '] }))).toBe(false);
    expect(validateQuestion(q(1))).toEqual([]);
    expect(validateQuestion({ ...q(1), extra: 1 })).toContain('unexpected field extra');
    expect(validateQuestion(q(1, { correct: 'E' as 'A' }))).toContain('correct');
    expect(validateQuestion(q(1, { sources: [] }))).toContain('sources');
  });

  it('tags each question with its lesson and counts what it skips', () => {
    const dir = bank({ 'S01-L01': [q(1), q(2, { status: 'draft' }), q(3, { signed_off_by: ['writer-one'] }), q(4, { verified_by: '' })] });
    const sel = selectApproved(dir);
    expect(sel.problems).toEqual([]);
    expect(sel.items.map(i => [i.id, i.conceptId])).toEqual([['s01-l01-q001', 's01-l01']]);
    expect(sel.concepts.get('s01-l01')?.title).toBe('sample lesson');
    expect(sel.lessons[0]).toMatchObject({ total: 4, approved: 3, loaded: 1 });
    expect(sel.items[0]!.key).toEqual(['a']);
    expect(sel.sources.size).toBe(1);
    expect([...sel.sources.values()][0]!.url).toContain('openstax.org');
  });

  it('refuses a schema failure, a wrong id for the lesson and an over-long field, without echoing text', () => {
    const dir = bank({ 'S01-L01': [{ ...q(1), difficulty: 9 }, q(2, { id: 'other-q001' }), q(3, { stem: 'x'.repeat(1001) })] });
    const sel = selectApproved(dir);
    expect(sel.items).toEqual([]);
    expect(sel.problems).toHaveLength(3);
    expect(sel.problems.join('\n')).not.toContain('SAMPLE');
  });
});

describe('load-questions command', () => {
  it('dry run connects to nothing and prints counts per lesson, no question text', async () => {
    const dir = bank({ 'S01-L01': [q(1), q(2)] });
    const { code, out, connects } = await cli([dir], {});
    expect(code).toBe(0);
    expect(connects).toBe(0);
    expect(out).toContain('s01-l01');
    expect(out).toContain('2 question(s) in 1 lesson(s)');
    expect(out).toContain('items:         2 new rows');
    expect(out).not.toContain('SAMPLE');
  });

  it('writes the key only into item_answers, is idempotent, and a new wording is a new version', async () => {
    const dir = bank({ 'S01-L01': [q(1)] });
    const db = new FakeSupabase();
    expect((await cli([dir, '--apply', '--publish'], ENV, db)).code).toBe(0);
    const id = itemUuid('s01-l01-q001');
    expect(db.tables.items!.map(r => r.id)).toEqual([id]);
    expect(db.tables.item_answers!.filter(a => a.is_correct === true).map(a => a.choice_id)).toEqual(['a']);
    expect(db.tables.item_choices!.every(c => !('is_correct' in c))).toBe(true);
    expect(db.tables.item_versions![0]!.status).toBe('published');
    const before = db.writes.length;
    const again = await cli([dir, '--apply', '--publish'], ENV, db);
    expect(again.out).toContain('already matches');
    expect(db.writes.filter(w => w.rows > 0).length).toBe(before - db.writes.slice(0, before).filter(w => w.rows === 0).length);
    expect(db.tables.item_versions).toHaveLength(1);
    writeFileSync(join(dir, 'modules/s01/questions/S01-L01.json'), JSON.stringify([q(1, { stem: 'SAMPLE: reworded' })]));
    expect((await cli([dir, '--apply', '--publish'], ENV, db)).code).toBe(0);
    expect(db.tables.item_versions!.map(v => [v.version, v.status]).sort()).toEqual([[1, 'retired'], [2, 'published']]);
  });

  it('refuses a URL that is not the staging ref unless --production, and prod needs its own ref', async () => {
    const dir = bank({ 'S01-L01': [q(1)] });
    const prodUrl = { ...ENV, SUPABASE_URL: `https://${PROD}.supabase.co` };
    const a = await cli([dir, '--apply'], prodUrl);
    expect(a.code).toBe(1);
    expect(a.connects).toBe(0);
    expect((await cli([dir, '--apply', '--production'], prodUrl)).code).toBe(0);
    expect((await cli([dir, '--apply', '--production'], ENV)).connects).toBe(0);
    expect((await cli([dir, '--apply', '--production'], { ...prodUrl, CUEORY_PROD_PROJECT_REF: undefined })).code).toBe(1);
    expect((await cli([dir, '--apply'], { ...ENV, CUEORY_STAGING_PROJECT_REF: undefined })).code).toBe(1);
  });

  it('never prints the key, even from an error', async () => {
    const dir = bank({ 'S01-L01': [q(1)] });
    const db = new FakeSupabase();
    db.failWith = () => ({ message: `boom ${FAKE_KEY}`, code: 'XX000' });
    const r = await cli([dir, '--apply'], ENV, db);
    expect(r.code).toBe(1);
    expect(r.out).not.toContain(FAKE_KEY);
  });

  it('refuses a folder inside this repository', async () => {
    const r = await cli(['tests/unit'], {});
    expect(r.code).toBe(1);
    expect(r.out).toContain('inside the Cueory repository');
  });
});

describe('primarySource', () => {
  it('picks only openstax.org itself or its subdomains, never a look-alike host', () => {
    const lookalike = { url: 'https://notopenstax.org/sample' };
    const other = { url: 'https://example.gov/sample' };
    const real = { url: 'https://openstax.org/books/sample/pages/1' };
    expect(primarySource([lookalike, other] as never).url).toBe(lookalike.url);
    expect(primarySource([lookalike, real] as never).url).toBe(real.url);
    expect(primarySource([other, { url: 'https://cnx.openstax.org/x' }] as never).url).toBe('https://cnx.openstax.org/x');
  });
});
