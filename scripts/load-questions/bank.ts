/**
 * Reads the private question bank (lilchristxan/cueory-questions) and turns approved questions into the importer's
 * ImportItem shape. Pure apart from reading files. Nothing here ever prints or returns question text in a message:
 * problems name a file, a question id and a reason only.
 *
 * Bank layout: modules/<module>/questions/<LESSON-ID>.json, each a JSON array of questions shaped by the bank's
 * questions.schema.json (mirrored by validateQuestion below; the schema itself lives only in the private repository).
 *
 * Link to the site (D-84): an item belongs to a concept, and /learn/questions?concept=<slug> shows a concept's published
 * items. Each bank lesson becomes one concept whose slug is the lesson id in lowercase (M05-L02 -> m05-l02).
 */
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import type { ImportItem } from '../import-batch/parse.ts';
import type { CsvRow } from '../check-batch/csv.ts';

export const LETTERS = ['A', 'B', 'C', 'D'] as const;
type Letter = (typeof LETTERS)[number];
const lower = (l: Letter) => l.toLowerCase() as 'a' | 'b' | 'c' | 'd';

export interface BankSource { apa7: string; url: string; page: string }
export interface BankQuestion {
  id: string; modules: string[]; objective: string; stem: string;
  choices: Record<Letter, string>; correct: Letter;
  rationale: Record<'correct' | Letter, string>;
  difficulty: number; level_fit: string; tachyyy_eligible: boolean;
  sources: BankSource[]; written_by: string; verified_by: string; signed_off_by: string[];
  date: string; status: string; notes?: string;
}

const KEYS = ['id', 'modules', 'objective', 'stem', 'choices', 'correct', 'rationale', 'difficulty', 'level_fit',
  'tachyyy_eligible', 'sources', 'written_by', 'verified_by', 'signed_off_by', 'date', 'status', 'notes'];
const REQUIRED = KEYS.filter(k => k !== 'notes');
const isObj = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v);
const text = (v: unknown): v is string => typeof v === 'string' && v.length >= 1;

/** Mirrors questions.schema.json. Returns the reasons the question breaks it (no question text in them). */
export function validateQuestion(q: unknown): string[] {
  if (!isObj(q)) return ['not an object'];
  const bad: string[] = [];
  for (const k of REQUIRED) if (!(k in q)) bad.push(`missing ${k}`);
  for (const k of Object.keys(q)) if (!KEYS.includes(k)) bad.push(`unexpected field ${k}`);
  if (typeof q.id !== 'string' || !/^[a-z0-9][a-z0-9-]*$/.test(q.id)) bad.push('id shape');
  if (!Array.isArray(q.modules) || q.modules.length < 1 || !q.modules.every(text)) bad.push('modules');
  if (!text(q.objective)) bad.push('objective');
  if (!text(q.stem)) bad.push('stem');
  const letters = (o: unknown, extra: string[], what: string) => {
    const want = [...extra, ...LETTERS];
    if (!isObj(o) || Object.keys(o).length !== want.length || !want.every(k => text((o as Record<string, unknown>)[k]))) bad.push(what);
  };
  letters(q.choices, [], 'choices');
  if (!(LETTERS as readonly unknown[]).includes(q.correct)) bad.push('correct');
  letters(q.rationale, ['correct'], 'rationale');
  if (!Number.isInteger(q.difficulty) || (q.difficulty as number) < 1 || (q.difficulty as number) > 5) bad.push('difficulty');
  if (q.level_fit !== 'fits module' && q.level_fit !== 'too advanced for module') bad.push('level_fit');
  if (typeof q.tachyyy_eligible !== 'boolean') bad.push('tachyyy_eligible');
  if (!Array.isArray(q.sources) || q.sources.length !== 3 || !q.sources.every(s =>
    isObj(s) && Object.keys(s).length === 3 && text(s.apa7) && typeof s.url === 'string' && /^https:\/\//.test(s.url) && typeof s.page === 'string')) bad.push('sources');
  if (!text(q.written_by)) bad.push('written_by');
  if (typeof q.verified_by !== 'string') bad.push('verified_by');
  if (!Array.isArray(q.signed_off_by) || !q.signed_off_by.every(s => typeof s === 'string')) bad.push('signed_off_by');
  if (typeof q.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(q.date)) bad.push('date');
  if (!['approved', 'rejected', 'needs-fix', 'draft'].includes(q.status as string)) bad.push('status');
  if ('notes' in q && typeof q.notes !== 'string') bad.push('notes');
  return bad;
}

/** Approved, verified, and signed off by two different people (names compared ignoring case and spacing). */
export function isReleasable(q: BankQuestion): boolean {
  const names = new Set(q.signed_off_by.map(n => n.trim().toLowerCase().replace(/\s+/g, ' ')).filter(Boolean));
  return q.status === 'approved' && q.verified_by.trim() !== '' && names.size >= 2;
}

// ---- mapping to the database's shapes

const CONTROL = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/u;
const hostOf = (url: string): string => { try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return ''; } };
export const sourceSlug = (url: string): string => `bank-${createHash('sha1').update(url).digest('hex').slice(0, 16)}`;

/** The one source a version can keep (item_versions.source_id): an OpenStax page if cited, else the first source. */
export function primarySource(sources: BankSource[]): BankSource {
  return sources.find(s => { const host = hostOf(s.url); return host === 'openstax.org' || host.endsWith('.openstax.org'); }) ?? sources[0]!;
}

export function toImportItem(q: BankQuestion, lessonSlug: string): ImportItem {
  const src = primarySource(q.sources);
  return {
    id: q.id, conceptId: lessonSlug, type: 'single', stem: q.stem, rationale: q.rationale.correct,
    choices: LETTERS.map(l => ({ id: lower(l), text: q.choices[l] })),
    key: [lower(q.correct)],
    rationales: Object.fromEntries(LETTERS.map(l => [lower(l), q.rationale[l]])),
    sourceIds: [sourceSlug(src.url)], version: 1,
  };
}

export function sourceRow(q: BankQuestion): { slug: string; row: CsvRow } {
  const src = primarySource(q.sources);
  const title = [...src.apa7.replace(/\s+/g, ' ').trim()].slice(0, 300).join('');
  return { slug: sourceSlug(src.url), row: { title, publisher: hostOf(src.url).slice(0, 200), url: src.url, license: 'see the source page' } };
}

// ---- reading a checkout

export interface LessonReport {
  lesson: string; file: string; total: number; approved: number; loaded: number;
  skipped: Record<string, number>;
}
export interface Selection {
  items: ImportItem[]; concepts: Map<string, CsvRow>; sources: Map<string, CsvRow>;
  lessons: LessonReport[]; problems: string[];
}

const LESSON_FILE = /^([A-Za-z0-9]+-L[0-9]+)\.json$/;

/** Lesson titles from QUEUE.csv, when the checkout has one (title only; no question text). */
function titles(dir: string): Map<string, string> {
  const map = new Map<string, string>();
  const file = join(dir, 'QUEUE.csv');
  if (!existsSync(file)) return map;
  for (const line of readFileSync(file, 'utf8').split(/\r?\n/).slice(1)) {
    const m = /^([^,]+),[^,]*,[^,]*,"?([^",]*)"?,/.exec(line);
    if (m) map.set(m[1]!.toLowerCase(), m[2]!.trim());
  }
  return map;
}

export function selectApproved(dir: string): Selection {
  const sel: Selection = { items: [], concepts: new Map(), sources: new Map(), lessons: [], problems: [] };
  const queue = titles(dir);
  const modules = join(dir, 'modules');
  if (!existsSync(modules)) { sel.problems.push('there is no modules/ folder in that directory'); return sel; }
  const seen = new Set<string>();
  for (const mod of readdirSync(modules).sort()) {
    const qdir = join(modules, mod, 'questions');
    if (!existsSync(qdir) || !statSync(qdir).isDirectory()) continue;
    for (const name of readdirSync(qdir).sort()) {
      const m = LESSON_FILE.exec(name);
      if (!m) continue;
      const slug = m[1]!.toLowerCase();
      const rel = `modules/${mod}/questions/${name}`;
      let data: unknown;
      try { data = JSON.parse(readFileSync(join(qdir, name), 'utf8')); } catch { sel.problems.push(`${rel}: not valid JSON`); continue; }
      if (!Array.isArray(data)) { sel.problems.push(`${rel}: expected a JSON array`); continue; }
      const report: LessonReport = { lesson: slug, file: rel, total: data.length, approved: 0, loaded: 0, skipped: {} };
      const skip = (why: string) => { report.skipped[why] = (report.skipped[why] ?? 0) + 1; };
      for (const raw of data) {
        const status = isObj(raw) ? raw.status : undefined;
        if (status !== 'approved') { skip(`status ${typeof status === 'string' ? status : 'missing'}`); continue; }
        report.approved++;
        const bad = validateQuestion(raw);
        if (bad.length) { skip('fails the bank schema'); sel.problems.push(`${rel}: ${(raw as BankQuestion).id ?? '(no id)'} fails the schema (${bad.join(', ')})`); continue; }
        const q = raw as BankQuestion;
        if (!isReleasable(q)) { skip('not verified and signed off by two different writers'); continue; }
        if (!q.id.startsWith(`${slug}-q`)) { skip('id does not match its lesson file'); sel.problems.push(`${rel}: ${q.id} does not start with ${slug}-q`); continue; }
        if (seen.has(q.id)) { skip('duplicate id'); sel.problems.push(`${rel}: ${q.id} appears twice`); continue; }
        const item = toImportItem(q, slug);
        const limits = [
          [q.stem, 1000, 'stem'], ...LETTERS.flatMap(l => [[q.choices[l], 300, `choice ${l}`], [q.rationale[l], 600, `rationale ${l}`]] as const),
        ] as const;
        const over = limits.filter(([t, max]) => [...t].length > max || CONTROL.test(t)).map(([, , what]) => what);
        if (over.length) { skip('too long or has control characters for the database'); sel.problems.push(`${rel}: ${q.id}: ${over.join(', ')} cannot be stored as written`); continue; }
        seen.add(q.id);
        report.loaded++;
        sel.items.push(item);
        const s = sourceRow(q);
        if (!sel.sources.has(s.slug)) sel.sources.set(s.slug, s.row);
      }
      if (report.loaded) sel.concepts.set(slug, { title: (queue.get(slug) || slug).slice(0, 200) });
      sel.lessons.push(report);
    }
  }
  return sel;
}
