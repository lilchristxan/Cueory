import { describe, expect, it } from 'vitest';
import { loadPretestPools, openPretest, type PretestLesson } from '../../src/islands/pretestdata';
import type { PublicTable, PublishedClient, Query, Reply } from '../../src/islands/publishedquestions';

// Invented, clearly labeled non-clinical fixtures: no question-bank data, keys or real accounts.
type Row = Record<string, unknown>;
const uuid = (n: number) => `00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;

/** A small fake of the website's read access: published concepts, items, versions and choices. */
class FakeClient {
  tables: Record<string, Row[]> = { concepts: [], items: [], item_versions: [], item_choices: [] };
  rpcCalls: [string, unknown][] = [];
  failSlug?: string;
  private n = 0;
  addConcept(slug: string, questions: number) {
    const cid = uuid(1 + this.tables.concepts!.length);
    this.tables.concepts!.push({ id: cid, slug, title: `sample ${slug}`, published: true });
    for (let i = 0; i < questions; i++) {
      const k = ++this.n;
      this.tables.items!.push({ id: uuid(1000 + k), concept_id: cid, type: 'single', created_at: `2026-11-01T00:00:${String(k).padStart(4, '0')}Z` });
      this.tables.item_versions!.push({ id: uuid(5000 + k), item_id: uuid(1000 + k), version: 1, stem: `sample stem ${k}`, status: 'published' });
      for (const letter of ['a', 'b']) this.tables.item_choices!.push({ item_version_id: uuid(5000 + k), choice_id: letter, text: `sample ${letter}${k}` });
    }
  }
  from(table: PublicTable) {
    return { select: (columns: string) => this.query(table, columns) };
  }
  rpc(name: string, args: unknown) { this.rpcCalls.push([name, args]); return Promise.resolve({ data: null, error: null }); }
  private query(table: string, columns: string): Query {
    const eq: [string, unknown][] = []; const inn: [string, readonly string[]][] = [];
    let range: [number, number] | undefined;
    const builder: Query = {
      eq: (c, v) => { eq.push([c, v]); return builder; },
      in: (c, v) => { inn.push([c, v]); return builder; },
      order: () => builder,
      range: (a, b) => { range = [a, b]; return builder; },
      then: (ok, bad) => Promise.resolve().then((): Reply => {
        if (table === 'concepts' && eq.some(([c, v]) => c === 'slug' && v === this.failSlug)) return { data: null, error: { message: 'boom' } };
        let rows = this.tables[table]!.filter(r => eq.every(([c, v]) => r[c] === v) && inn.every(([c, v]) => v.includes(r[c] as string)));
        if (range) rows = rows.slice(range[0], range[1] + 1);
        const wanted = columns.split(',').map(c => c.trim());
        return { data: rows.map(r => Object.fromEntries(wanted.map(c => [c, r[c]]))), error: null };
      }).then(ok, bad),
    };
    return builder;
  }
}

const lessons: PretestLesson[] = ['m01-l01', 'm01-l02', 'm01-l03'].map(id => ({ id, title: `sample ${id}`, slug: id, href: `/x/${id}` }));
const signedIn = async () => ({ signedIn: true as const, userId: 'u', email: 'a@example.test' });
const asClient = (c: FakeClient) => c as unknown as PublishedClient;

describe('loadPretestPools', () => {
  it('reads each lesson\'s published questions; a lesson with none is just empty', async () => {
    const client = new FakeClient();
    client.addConcept('m01-l01', 3);
    client.addConcept('m01-l03', 2);
    const loaded = await loadPretestPools(asClient(client), lessons);
    if (!loaded.ok) throw new Error('expected pools');
    expect(loaded.pools.map(p => [p.lesson, p.questionIds.length])).toEqual([['m01-l01', 3], ['m01-l02', 0], ['m01-l03', 2]]);
    expect(loaded.byId.size).toBe(5);
  });
  it('fails the whole load when any lesson fails to load, without exposing the message', async () => {
    const client = new FakeClient();
    client.addConcept('m01-l01', 3);
    client.addConcept('m01-l02', 3);
    client.failSlug = 'm01-l02';
    expect(await loadPretestPools(asClient(client), lessons)).toEqual({ ok: false });
  });
});

describe('openPretest', () => {
  it('is off when accounts are off, and reads nothing signed out', async () => {
    expect(await openPretest('/p', lessons, async () => null, signedIn)).toEqual({ view: 'off' });
    const client = new FakeClient();
    client.addConcept('m01-l01', 3);
    const out = await openPretest('/learn/pretest/m01', lessons, async () => asClient(client), async () => ({ signedIn: false }));
    expect(out).toEqual({ view: 'signed-out', next: '/learn/pretest/m01' });
    expect(client.tables.concepts!.length).toBe(1);
  });
  it('is failed when the client cannot be made', async () => {
    expect(await openPretest('/p', lessons, async () => { throw new Error('x'); }, signedIn)).toEqual({ view: 'failed' });
  });
  it('is empty when no lesson has two published questions', async () => {
    const client = new FakeClient();
    client.addConcept('m01-l01', 1);
    expect(await openPretest('/p', lessons, async () => asClient(client), signedIn)).toEqual({ view: 'empty' });
  });
  it('draws 2 per lesson with matching public questions and versions, and checks only through the client\'s rpc', async () => {
    const client = new FakeClient();
    client.addConcept('m01-l01', 4);
    client.addConcept('m01-l02', 1);
    client.addConcept('m01-l03', 2);
    const out = await openPretest('/p', lessons, async () => asClient(client), signedIn, () => 0.5);
    if (out.view !== 'ready') throw new Error('expected ready');
    expect(out.draws.map(d => [d.lesson, d.questionIds.length])).toEqual([['m01-l01', 2], ['m01-l03', 2]]);
    expect(out.questions.map(q => q.id)).toEqual(out.draws.flatMap(d => d.questionIds));
    expect(out.versions.map(v => v.item_id)).toEqual(out.questions.map(q => q.id));
    for (const question of out.questions) expect(JSON.stringify(question)).not.toMatch(/key|correct|rationale/);
    expect(out.transport).toBe(client);
    expect(client.rpcCalls).toEqual([]);
  });
});
