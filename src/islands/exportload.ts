/**
 * Read a signed-in student's own export data (D-86, D-87, D-88, Task 140).
 *
 * The database's row-level security restricts the five table reads to the
 * current student. Reports must come from my_flags(), never from flags:
 * that table also contains private moderation fields.
 *
 * The caller adds browser-only progress, game stats and onboarding, and may
 * add the signed-in email from Auth. profiles does not store an email address.
 * No partial export is returned when any read or row shape fails, except that one notebook page that can't be read is
 * left out and named in the file.
 *
 * The sign-in record (Task 309) comes from Supabase Auth's auth.getUser(), which
 * asks Auth for the signed-in student only: user_metadata, the sign-in methods,
 * when the account was made and last signed in, and each identity's
 * identity_data (with Google: name, profile-photo link, Google account id, email
 * and whether it is verified). The sessions, with their browser and IP address,
 * come from my_sessions(), because the browser can't read auth.sessions.
 *
 * study_events has no cap: it is read page by page and each checked page is
 * written straight into StudyEventPages, so a long history never sits in memory
 * as one array of rows. Download the result with exportJsonBlob / exportCsvBlobs.
 *
 * notebooks, pages and clips (supabase/migrations/20261218090000_notebooks_pages_clips.sql) are the student's own
 * Notebook: every notebook, every page with its full text (the editor's JSON) and every saved clip with where it came
 * from. A database that does not have those tables yet (a page newer than its database) exports them as empty.
 */
import { FLAG_CONTEXT_KEYS, FLAG_PAGE_URL_MAX, FLAG_PAGE_URL_PATTERN } from './flagshape';
import { docCopy, jsonCopy, StudyEventPages, type ExportData, type JsonObject } from './exportdata';

export type ExportTable = 'profiles' | 'attempts' | 'exam_plans' | 'review_state' | 'study_events'
  | 'adaptive_block_progress' | 'adaptive_objective_progress' | 'adaptive_study_days'
  | 'notebooks' | 'pages' | 'clips';

interface ReadResult {
  data: unknown;
  error?: unknown;
}

type WholeTable = Exclude<ExportTable, 'study_events'>;

export interface ExportReader {
  /** Every row of a small, capped table in one result. */
  select(table: WholeTable, columns: string): PromiseLike<ReadResult>;
  /** study_events, one page at a time, in a stable order. */
  selectPages(table: 'study_events', columns: string): AsyncIterable<ReadResult>;
  rpc(name: ExportRpc): PromiseLike<ReadResult>;
  /** The signed-in student's own sign-in record: `{ user }`, as Supabase's auth.getUser() returns it. */
  user(): PromiseLike<ReadResult>;
}

/** PostgREST's "no function with that name" (PGRST202) and Postgres's undefined_function (42883): a page newer than its database. */
const MISSING_FUNCTION = 'missing function';
/** PostgREST's "no table with that name" (PGRST205) and Postgres's undefined_table (42P01): the same, for a table. */
const MISSING_TABLE = 'missing table';
function isMissingTable(error: unknown): boolean {
  const code = error && typeof error === 'object' && 'code' in error ? String((error as { code: unknown }).code) : '';
  return code === 'PGRST205' || code === '42P01';
}
function isMissingFunction(error: unknown): boolean {
  if (error === MISSING_FUNCTION) return true;
  const code = error && typeof error === 'object' && 'code' in error ? String((error as { code: unknown }).code) : '';
  return code === 'PGRST202' || code === '42883';
}

export type ExportRpc = 'my_flags' | 'my_flag_details' | 'my_sessions';

export type ExportLoadResult =
  | { ok: true; data: ExportData }
  | { ok: false; message: string };

const ERROR_MESSAGE = "we couldn't load all your saved data. please try again.";
const PAGE_SIZE = 500;

/** ExportData's caps. Refuse oversize sets instead of quietly dropping rows. study_events has none (see above). */
const LIMITS = {
  profiles: 1,
  attempts: 50_000,
  exam_plans: 10,
  review_state: 50_000,
  adaptive_block_progress: 500,
  adaptive_objective_progress: 3_000,
  adaptive_study_days: 3_700,
  notebooks: 50,
  pages: 2_000,
  clips: 20_000,
  my_flags: 10_000,
  my_flag_details: 10_000,
  my_sessions: 10_000,
  identities: 20,
} as const;

/** Exact, least-privilege columns from the existing Supabase migrations. */
const COLUMNS = {
  profiles: 'display_name,created_at,name_change_window_start,name_changes_in_window',
  attempts: 'id,item_version_id,picked,correct,created_at',
  exam_plans: 'id,course,exam_date,created_at',
  review_state: 'item_id,level,last_reviewed,next_review,updated_at',
  study_events: 'id,item_id,item_version_id,kind,ms_on_item,mark,at,created_at',
  adaptive_block_progress: 'id,block_id,module_id,stage,wants_deeper,last_activity_at,created_at,updated_at',
  adaptive_objective_progress: 'id,objective_id,block_id,right_count,wrong_count,last_correct,last_activity_at,created_at,updated_at',
  adaptive_study_days: 'id,day,created_at',
  notebooks: 'id,kind,course_id,title,created_at,updated_at',
  pages: 'id,notebook_id,parent_id,title,doc,trashed_at,revision,created_at,updated_at',
  clips: 'id,page_id,kind,text_content,image_path,source_path,source_title,created_at',
} as const;

function row(value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value) ||
      ![Object.prototype, null].includes(Object.getPrototypeOf(value))) {
    throw new Error('invalid export row');
  }
  return value as Record<string, unknown>;
}

/** Accept only own data properties. Never run getters supplied by a caller. */
function field(value: Record<string, unknown>, name: string): unknown {
  const descriptor = Object.getOwnPropertyDescriptor(value, name);
  if (!descriptor || !('value' in descriptor)) throw new Error('missing export field');
  return descriptor.value;
}

function text(value: Record<string, unknown>, name: string): string {
  const v = field(value, name);
  if (typeof v !== 'string') throw new Error('invalid export field');
  return v;
}

function nullableText(value: Record<string, unknown>, name: string): string | null {
  const v = field(value, name);
  if (v !== null && typeof v !== 'string') throw new Error('invalid export field');
  return v;
}

function truth(value: Record<string, unknown>, name: string): boolean {
  const v = field(value, name);
  if (typeof v !== 'boolean') throw new Error('invalid export field');
  return v;
}

function uuid(value: Record<string, unknown>, name: string): string {
  const v = text(value, name);
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(v)) {
    throw new Error('invalid export field');
  }
  return v;
}

/** A field Supabase Auth may leave out. A getter is still refused. */
function maybe(value: Record<string, unknown>, name: string): unknown {
  const descriptor = Object.getOwnPropertyDescriptor(value, name);
  if (!descriptor) return undefined;
  if (!('value' in descriptor)) throw new Error('invalid export field');
  return descriptor.value;
}

function optionalTimestamp(value: Record<string, unknown>, name: string): string | null {
  const v = maybe(value, name);
  return v === undefined || v === null ? null : timestamp(value, name);
}

/** user_metadata and identity_data: plain JSON objects, copied. A missing one is an empty object. */
function metadata(value: unknown): JsonObject {
  if (value === undefined || value === null) return {};
  row(value);
  const copy = jsonCopy(value);
  if (copy === undefined) throw new Error('invalid sign-in details');
  return copy as JsonObject;
}

function provider(value: unknown): string {
  if (typeof value !== 'string' || !/^[a-z0-9_-]{1,40}$/.test(value)) throw new Error('invalid sign-in method');
  return value;
}

/** A list Supabase Auth may leave out, as plain elements (no getters, no extra keys). */
function list(value: unknown, cap: number): unknown[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value) || value.length > cap || Object.keys(value).length !== value.length) {
    throw new Error('invalid sign-in list');
  }
  // Array.map reads an element before its callback runs, which would execute a malicious getter.
  // Inspect each own data descriptor before reading any element.
  const entries: unknown[] = [];
  for (let index = 0; index < value.length; index++) {
    const descriptor = Object.getOwnPropertyDescriptor(value, String(index));
    if (!descriptor || !('value' in descriptor)) throw new Error('invalid sign-in list');
    entries.push(descriptor.value);
  }
  return entries;
}

/** The sign-in record, from auth.getUser(). Only the fields named in ExportData['account']. */
function account(data: unknown): NonNullable<ExportData['account']> {
  const user = row(field(row(data), 'user'));
  const app = maybe(user, 'app_metadata');
  return {
    createdAt: timestamp(user, 'created_at'),
    lastSignInAt: optionalTimestamp(user, 'last_sign_in_at'),
    providers: app === undefined || app === null ? [] : list(maybe(row(app), 'providers'), 20).map(provider),
    userMetadata: metadata(maybe(user, 'user_metadata')),
    identities: list(maybe(user, 'identities'), LIMITS.identities).map((entry) => {
      const identity = row(entry);
      return {
        provider: provider(field(identity, 'provider')),
        identityData: metadata(maybe(identity, 'identity_data')),
        createdAt: optionalTimestamp(identity, 'created_at'),
        lastSignInAt: optionalTimestamp(identity, 'last_sign_in_at'),
      };
    }),
  };
}

function optionalUuid(value: Record<string, unknown>, name: string): string | null {
  return field(value, name) === null ? null : uuid(value, name);
}

/** Match exportJson's date validation, so it cannot silently discard a row. */
function isCalendarDay(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0000')) return false;
  const time = Date.parse(`${value}T00:00:00.000Z`);
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === value;
}

function calendarDay(value: Record<string, unknown>, name: string): string {
  const v = text(value, name);
  if (!isCalendarDay(v)) throw new Error('invalid export day');
  return v;
}

function timestamp(value: Record<string, unknown>, name: string): string {
  const v = text(value, name);
  // PostgREST timestamptz values have a timezone. Never normalize an impossible day or time.
  const match = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,6}))?(Z|[+-]\d{2}:\d{2})$/.exec(v);
  if (!match || !isCalendarDay(match[1]!) || Number(match[2]) > 23 ||
      Number(match[3]) > 59 || Number(match[4]) > 59 || !Number.isFinite(Date.parse(v))) {
    throw new Error('invalid export timestamp');
  }
  return v;
}

function courseSlug(value: Record<string, unknown>): string {
  const v = text(value, 'course');
  if (v.length > 80 || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(v)) throw new Error('invalid course');
  return v;
}

function reportPage(value: Record<string, unknown>): string {
  const v = text(value, 'page');
  if (v.length > 200 || !/^\/[A-Za-z0-9._~/%:@!$&'()*+,;=-]*$/.test(v) || v.startsWith('//')) {
    throw new Error('invalid report page');
  }
  return v;
}

function reportReason(value: Record<string, unknown>): string {
  const v = text(value, 'reason');
  if (!['wrong-fact', 'typo', 'confusing', 'broken', 'other'].includes(v)) throw new Error('invalid report reason');
  return v;
}

function reportComment(value: Record<string, unknown>): string | null {
  const v = nullableText(value, 'comment');
  if (v !== null && ([...v].length < 1 || [...v].length > 1000 || /[\x01-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(v))) {
    throw new Error('invalid report comment');
  }
  return v;
}

/** flags.page_url's own rule (flags_page_url_shape): an http(s) address with no query string and only a plain anchor. */
function reportPageUrl(value: Record<string, unknown>): string | null {
  const v = nullableText(value, 'page_url');
  if (v !== null && (v.length > FLAG_PAGE_URL_MAX || !FLAG_PAGE_URL_PATTERN.test(v))) throw new Error('invalid report page address');
  return v;
}

/** flags.context's own rule: a flat object under the listed keys, with short values. */
function reportContext(value: Record<string, unknown>): Record<string, string | number | boolean> | null {
  const v = field(value, 'context');
  if (v === null) return null;
  if (typeof v !== 'object' || Array.isArray(v) || ![Object.prototype, null].includes(Object.getPrototypeOf(v))) throw new Error('invalid report details');
  const out: Record<string, string | number | boolean> = {};
  for (const key of Object.keys(v)) {
    const item = (v as Record<string, unknown>)[key];
    const ok = (FLAG_CONTEXT_KEYS as readonly string[]).includes(key) &&
      (typeof item === 'boolean' || (typeof item === 'number' && Number.isFinite(item)) || (typeof item === 'string' && item.length <= 80));
    if (!ok) throw new Error('invalid report details');
    out[key] = item as string | number | boolean;
  }
  return out;
}

/** study_events' own checks: one of three kinds, 0 to 30 minutes, and a mark exactly when the kind is a mark. */
function studyEvent(value: Record<string, unknown>) {
  const kind = text(value, 'kind');
  if (!['answered', 'marked', 'skipped'].includes(kind)) throw new Error('invalid study event kind');
  const msOnItem = field(value, 'ms_on_item');
  if (typeof msOnItem !== 'number' || !Number.isSafeInteger(msOnItem) || msOnItem < 0 || msOnItem > 1_800_000) {
    throw new Error('invalid study event time on item');
  }
  const mark = nullableText(value, 'mark');
  if (mark !== null && !['know', 'learning'].includes(mark)) throw new Error('invalid study event mark');
  if ((kind === 'marked') !== (mark !== null)) throw new Error('invalid study event mark');
  return {
    itemId: uuid(value, 'item_id'),
    itemVersionId: uuid(value, 'item_version_id'),
    kind,
    msOnItem,
    mark,
    at: timestamp(value, 'at'),
    createdAt: timestamp(value, 'created_at'),
  };
}

function entries<T>(data: unknown, map: (value: Record<string, unknown>) => T): T[] {
  if (!Array.isArray(data) || Object.keys(data).length !== data.length) throw new Error('invalid export result');
  const mapped: T[] = [];
  for (let index = 0; index < data.length; index++) {
    const descriptor = Object.getOwnPropertyDescriptor(data, String(index));
    if (!descriptor || !('value' in descriptor)) throw new Error('invalid export result');
    mapped.push(map(row(descriptor.value)));
  }
  return mapped;
}

async function fetchRows(reader: ExportReader, table: WholeTable, missingIsEmpty = false): Promise<unknown> {
  const reply = await reader.select(table, COLUMNS[table]);
  if (missingIsEmpty && reply && (reply.error === MISSING_TABLE || isMissingTable(reply.error))) return [];
  if (!reply || reply.error != null || !Array.isArray(reply.data)) throw new Error('export read failed');
  if (reply.data.length > LIMITS[table]) throw new Error('export is too large');
  return reply.data;
}

/** The notebook tables' own rules (20261218090000_notebooks_pages_clips.sql). */
const SITE_PATH = /^\/[A-Za-z0-9._~/%:@!$&'()*+,;=-]*$/;
function sitePath(value: string | null, max: number): string | null {
  if (value !== null && (value.length < 1 || value.length > max || !SITE_PATH.test(value) || value.startsWith('//'))) {
    throw new Error('invalid notebook path');
  }
  return value;
}
function sized(value: string, min: number, max: number): string {
  if ([...value].length < min || [...value].length > max) throw new Error('invalid notebook text');
  return value;
}

function notebook(r: Record<string, unknown>) {
  const kind = text(r, 'kind');
  const courseId = nullableText(r, 'course_id');
  if (!['course', 'lab', 'custom'].includes(kind) || (kind === 'course') !== (courseId !== null) ||
      (courseId !== null && (courseId.length > 80 || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(courseId)))) {
    throw new Error('invalid notebook');
  }
  return {
    id: uuid(r, 'id'), kind, courseId, title: sized(text(r, 'title'), 1, 200),
    createdAt: timestamp(r, 'created_at'), updatedAt: timestamp(r, 'updated_at'),
  };
}

type NotebookPageRow = NonNullable<ExportData['notebookPages']>[number];

/** One page that breaks a rule goes on as it was read: exportdata.ts leaves it out and names it in `dropped`. */
function notebookPageOrRaw(r: Record<string, unknown>): NotebookPageRow {
  try {
    return notebookPage(r);
  } catch {
    const raw = (name: string) => Object.getOwnPropertyDescriptor(r, name)?.value as unknown;
    return {
      id: raw('id'), notebookId: raw('notebook_id'), parentId: raw('parent_id'), title: raw('title'), doc: raw('doc'),
      trashedAt: raw('trashed_at'), revision: raw('revision'), createdAt: raw('created_at'), updatedAt: raw('updated_at'),
    } as NotebookPageRow;
  }
}

function notebookPage(r: Record<string, unknown>): NotebookPageRow {
  const doc = field(r, 'doc');
  row(doc);
  const copy = docCopy(doc);
  if (copy === undefined) throw new Error('invalid notebook page');
  return {
    id: uuid(r, 'id'), notebookId: uuid(r, 'notebook_id'), parentId: optionalUuid(r, 'parent_id'),
    title: sized(text(r, 'title'), 0, 200), doc: copy as JsonObject,
    trashedAt: field(r, 'trashed_at') === null ? null : timestamp(r, 'trashed_at'),
    revision: count(r, 'revision'), createdAt: timestamp(r, 'created_at'), updatedAt: timestamp(r, 'updated_at'),
  };
}

function notebookClip(r: Record<string, unknown>) {
  const kind = text(r, 'kind');
  const textContent = nullableText(r, 'text_content');
  const imagePath = sitePath(nullableText(r, 'image_path'), 500);
  if (!(kind === 'text' && textContent !== null && imagePath === null) && !(kind === 'image' && imagePath !== null && textContent === null)) {
    throw new Error('invalid notebook clip');
  }
  return {
    id: uuid(r, 'id'), pageId: uuid(r, 'page_id'), kind,
    textContent: textContent === null ? null : sized(textContent, 1, 5000), imagePath,
    sourcePath: sitePath(text(r, 'source_path'), 200)!, sourceTitle: sized(text(r, 'source_title'), 1, 200),
    createdAt: timestamp(r, 'created_at'),
  };
}

/** Draft 4 ids (scripts/check-curriculum.mjs): a lesson block 'M05-L02', an objective 'M05-L02-O01', a module 'M05'. */
const MODULE_ID = /^(M\d\d|MH\d|MM\d|X1)$/;
const BLOCK_ID = /^(M\d\d|MH\d|MM\d|X1)-L\d\d$/;
const OBJECTIVE_ID = /^(M\d\d|MH\d|MM\d|X1)-L\d\d-O\d\d$/;
/** The Stage type in adaptive-learning/module-path.ts. */
const ADAPTIVE_STAGES = ['input', 'practice', 'diagnostic', 'adaptive', 'ready', 'deeper', 'exam', 'complete'];

function pattern(value: Record<string, unknown>, name: string, expected: RegExp): string {
  const v = text(value, name);
  if (!expected.test(v)) throw new Error('invalid export field');
  return v;
}

function count(value: Record<string, unknown>, name: string): number {
  const v = field(value, name);
  if (typeof v !== 'number' || !Number.isInteger(v) || v < 0 || v > 1_000_000) throw new Error('invalid export field');
  return v;
}

function pickedLetters(value: Record<string, unknown>): string[] {
  const letters = field(value, 'picked');
  if (!Array.isArray(letters) || letters.length < 1 || letters.length > 5 ||
      Object.keys(letters).length !== letters.length) throw new Error('invalid picked choices');
  const result: string[] = [];
  for (let index = 0; index < letters.length; index++) {
    const descriptor = Object.getOwnPropertyDescriptor(letters, String(index));
    const letter = descriptor && 'value' in descriptor ? descriptor.value : undefined;
    if (typeof letter !== 'string' || !/^[a-e]$/.test(letter)) throw new Error('invalid picked choices');
    result.push(letter);
  }
  if (new Set(result).size !== result.length) throw new Error('duplicate picked choices');
  return result;
}

/** Returns every section supplied by the database, or nothing if a read fails. */
export async function loadExport(reader: ExportReader): Promise<ExportLoadResult> {
  try {
    const profiles = entries(await fetchRows(reader, 'profiles'), (r) => {
      // Preserve current staging's display-name change-history fields.
      const changes = field(r, 'name_changes_in_window');
      if (typeof changes !== 'number' || !Number.isInteger(changes) || changes < 0 || changes > 10) {
        throw new Error('invalid name change count');
      }
      return {
        displayName: nullableText(r, 'display_name'),
        createdAt: timestamp(r, 'created_at'),
        nameChangeWindowStart: field(r, 'name_change_window_start') === null ? null : timestamp(r, 'name_change_window_start'),
        nameChangesInWindow: changes,
      };
    });
    const attempts = entries(await fetchRows(reader, 'attempts'), (r) => ({
      itemVersionId: uuid(r, 'item_version_id'),
      picked: pickedLetters(r),
      correct: truth(r, 'correct'),
      createdAt: timestamp(r, 'created_at'),
    }));
    const examPlans = entries(await fetchRows(reader, 'exam_plans'), (r) => ({
      course: courseSlug(r),
      examDate: calendarDay(r, 'exam_date'),
      createdAt: timestamp(r, 'created_at'),
    }));
    const reviewRows = entries(await fetchRows(reader, 'review_state'), (r) => {
      const level = field(r, 'level');
      if (typeof level !== 'number' || !Number.isInteger(level) || level < 0 || level > 3) {
        throw new Error('invalid review level');
      }
      return {
        itemId: uuid(r, 'item_id'),
        level,
        lastReviewed: calendarDay(r, 'last_reviewed'),
        nextReview: calendarDay(r, 'next_review'),
        updatedAt: timestamp(r, 'updated_at'),
      };
    });
    const adaptiveBlocks = entries(await fetchRows(reader, 'adaptive_block_progress'), (r) => {
      const blockId = pattern(r, 'block_id', BLOCK_ID);
      const moduleId = pattern(r, 'module_id', MODULE_ID);
      const stage = text(r, 'stage');
      if (!ADAPTIVE_STAGES.includes(stage) || !blockId.startsWith(`${moduleId}-`)) throw new Error('invalid adaptive block');
      return {
        blockId, moduleId, stage, wantsDeeper: truth(r, 'wants_deeper'),
        lastActivityAt: timestamp(r, 'last_activity_at'), createdAt: timestamp(r, 'created_at'), updatedAt: timestamp(r, 'updated_at'),
      };
    });
    const adaptiveObjectives = entries(await fetchRows(reader, 'adaptive_objective_progress'), (r) => {
      const objectiveId = pattern(r, 'objective_id', OBJECTIVE_ID);
      const blockId = pattern(r, 'block_id', BLOCK_ID);
      const right = count(r, 'right_count');
      const wrong = count(r, 'wrong_count');
      const lastCorrect = truth(r, 'last_correct');
      if (!objectiveId.startsWith(`${blockId}-O`) || (lastCorrect ? right === 0 : wrong === 0)) throw new Error('invalid adaptive objective');
      return {
        objectiveId, blockId, rightCount: right, wrongCount: wrong, lastCorrect,
        lastActivityAt: timestamp(r, 'last_activity_at'), createdAt: timestamp(r, 'created_at'), updatedAt: timestamp(r, 'updated_at'),
      };
    });
    const adaptiveDays = entries(await fetchRows(reader, 'adaptive_study_days'), (r) => ({
      day: calendarDay(r, 'day'), createdAt: timestamp(r, 'created_at'),
    }));
    const notebooks = entries(await fetchRows(reader, 'notebooks', true), notebook);
    const notebookPages = entries(await fetchRows(reader, 'pages', true), notebookPageOrRaw);
    const notebookClips = entries(await fetchRows(reader, 'clips', true), notebookClip);
    // Each page is checked strictly (one bad row refuses the export) and written out before the next is read.
    const studyEvents = new StudyEventPages();
    for await (const page of reader.selectPages('study_events', COLUMNS.study_events)) {
      if (!page || page.error != null || !Array.isArray(page.data)) throw new Error('export read failed');
      studyEvents.add(entries(page.data, studyEvent));
    }
    const reply = await reader.rpc('my_flags');
    if (!reply || reply.error != null || !Array.isArray(reply.data) || reply.data.length > LIMITS.my_flags) {
      throw new Error('report export read failed');
    }
    // The page address and device details kept with each report (my_flag_details, 20261205090000), merged in by report id.
    const detailReply = await reader.rpc('my_flag_details');
    // A page that reaches a project before 20261205090000 is applied has no my_flag_details: the reports still export,
    // with no page address or details. Any other failure still refuses the whole export.
    const detailsMissing = !!detailReply && isMissingFunction(detailReply.error);
    if (!detailsMissing && (!detailReply || detailReply.error != null || !Array.isArray(detailReply.data) || detailReply.data.length > LIMITS.my_flag_details)) {
      throw new Error('report details read failed');
    }
    const details = new Map<string, { pageUrl: string | null; context: Record<string, string | number | boolean> | null }>();
    for (const entry of entries(detailsMissing ? [] : detailReply.data, (r) => ({ id: uuid(r, 'id'), pageUrl: reportPageUrl(r), context: reportContext(r) }))) {
      details.set(entry.id, { pageUrl: entry.pageUrl, context: entry.context });
    }
    const reports = entries(reply.data, (r) => ({
      id: uuid(r, 'id'),
      page: reportPage(r),
      itemId: optionalUuid(r, 'item_id'),
      itemVersionId: optionalUuid(r, 'item_version_id'),
      reason: reportReason(r),
      comment: reportComment(r),
      pageUrl: details.get(uuid(r, 'id'))?.pageUrl ?? null,
      context: details.get(uuid(r, 'id'))?.context ?? null,
      createdAt: timestamp(r, 'created_at'),
    }));
    const sessionReply = await reader.rpc('my_sessions');
    if (!sessionReply || sessionReply.error != null || !Array.isArray(sessionReply.data) ||
        sessionReply.data.length > LIMITS.my_sessions) {
      throw new Error('session export read failed');
    }
    // The session id is only the read cursor and is not exported.
    const sessions = entries(sessionReply.data, (r) => {
      uuid(r, 'id');
      return {
        createdAt: optionalTimestamp(r, 'created_at'),
        updatedAt: optionalTimestamp(r, 'updated_at'),
        notAfter: optionalTimestamp(r, 'not_after'),
        userAgent: nullableText(r, 'user_agent'),
        ip: nullableText(r, 'ip'),
      };
    });
    const who = await reader.user();
    if (!who || who.error != null) throw new Error('sign-in record read failed');
    const ownAccount = account(who.data);
    // Preserve staging's scalar signInDetails download alongside Task 309's richer account record.
    // account() has already copied metadata without invoking getters or toJSON hooks.
    const signInDetails = Object.entries(ownAccount.userMetadata ?? {}).flatMap(([name, value]) => {
      if (name.length < 1 || name.length > 100 ||
          !(value === null || typeof value === 'boolean' ||
            (typeof value === 'number' && Number.isFinite(value)) ||
            (typeof value === 'string' && value.length <= 2048))) return [];
      return [{ name, value }];
    }).slice(0, 100);
    return {
      ok: true,
      data: {
        profile: profiles[0] ?? {}, signInDetails, account: ownAccount,
        attempts, examPlans, reviewRows, reports, sessions, studyEvents,
        adaptiveBlocks, adaptiveObjectives, adaptiveDays,
        notebooks, notebookPages, notebookClips,
      },
    };
  } catch {
    // Never show or log a database error. It could contain another person's data or SQL internals.
    return { ok: false, message: ERROR_MESSAGE };
  }
}

interface SupabaseQuery {
  order(column: string, options: { ascending: boolean }): SupabaseQuery;
  gt(column: string, value: string): SupabaseQuery;
  range(from: number, to: number): PromiseLike<ReadResult>;
}

/** Small structural interface: importing this module does not import Supabase or start a session. */
export interface SupabaseExportClient {
  from(table: ExportTable): { select(columns: string): SupabaseQuery };
  rpc(name: ExportRpc): SupabaseQuery;
  auth: { getUser(): PromiseLike<ReadResult> };
}

/** Stable unique row keys for keyset pagination. profiles has at most one row. */
const CURSOR_COLUMN: Record<ExportTable | ExportRpc, string | null> = {
  profiles: null,
  attempts: 'id',
  exam_plans: 'id',
  review_state: 'item_id',
  study_events: 'id',
  adaptive_block_progress: 'id',
  adaptive_objective_progress: 'id',
  adaptive_study_days: 'id',
  notebooks: 'id',
  pages: 'id',
  clips: 'id',
  my_flags: 'id',
  my_flag_details: 'id',
  my_sessions: 'id',
};

/**
 * Read a set page by page in stable key order. Unlike offset pagination, deleting a previously
 * read row while the export runs cannot move a later row past the next page's cursor.
 * A keyset cursor is read only from the database's UUID primary key and is never exported,
 * except my_flags' public report id. New writes while reading are not a database snapshot.
 * The cursor must rise strictly on every row, so reading always ends. A failed read is
 * yielded as an error page and ends the set.
 */
async function* pages(makeQuery: () => SupabaseQuery, which: ExportTable | ExportRpc): AsyncGenerator<ReadResult> {
  const key = CURSOR_COLUMN[which];
  let cursor: string | null = null;
  for (;;) {
    let query = makeQuery();
    query = query.order(key ?? 'created_at', { ascending: true });
    if (key !== null && cursor !== null) query = query.gt(key, cursor);
    const reply = await query.range(0, PAGE_SIZE - 1);
    if (!reply || reply.error != null || !Array.isArray(reply.data)) {
      yield {
        data: null,
        error: isMissingFunction(reply?.error) ? MISSING_FUNCTION : isMissingTable(reply?.error) ? MISSING_TABLE : 'read failed',
      };
      return;
    }
    if (key !== null) {
      for (const entry of reply.data) {
        const next = uuid(row(entry), key);
        if (cursor !== null && next <= cursor) { yield { data: null, error: 'invalid cursor ordering' }; return; }
        cursor = next;
      }
    }
    yield { data: reply.data, error: null };
    if (reply.data.length < PAGE_SIZE) return;
    if (key === null) { yield { data: null, error: 'too many profiles' }; return; }
  }
}

/** Read a whole capped set, refusing it if it passes its cap. */
async function allPages(makeQuery: () => SupabaseQuery, which: WholeTable | ExportRpc): Promise<ReadResult> {
  const results: unknown[] = [];
  for await (const page of pages(makeQuery, which)) {
    if (page.error != null || !Array.isArray(page.data)) return { data: null, error: page.error };
    if (results.length + page.data.length > LIMITS[which]) return { data: null, error: 'too many rows' };
    results.push(...page.data);
  }
  return { data: results, error: null };
}

/**
 * Uses only the tables and RPC explicitly allowed by Task 61 (and study_events, Task 140; my_sessions and
 * auth.getUser(), Task 309).
 */
export function fromSupabase(client: SupabaseExportClient): ExportReader {
  return {
    select: (table, columns) => allPages(() => client.from(table).select(columns), table),
    selectPages: (table, columns) => pages(() => client.from(table).select(columns), table),
    rpc: (name) => allPages(() => client.rpc(name), name),
    user: () => client.auth.getUser(),
  };
}
