/**
 * The one-time "bring in your progress from this device?" offer after sign-in (Task 143).
 *
 * Decision rules and the accept/decline steps only: no DOM, no Supabase package, no clock (today is passed in).
 * GuestImportOffer.tsx supplies browser storage, a lock, and small database adapters built here.
 *
 * One marker per account and browser, the one guestimportrun.ts already uses (`cueory-guest-imported:<id>`):
 * absent means "not asked yet"; `1` means imported (written by runGuestImport, or here after an import with no card
 * rows); `declined` means the student chose "not now". Any value stops both the offer and runGuestImport, so an
 * account is never offered or imported twice in this browser. Delete-my-account already clears every marker.
 */
import { importRows, type GuestImportRow, type IdMap } from './guestimport';
import { GUEST_IMPORT_MARKER_PREFIX, runGuestImport, type GuestImportDb } from './guestimportrun';
import { examPlanRow, importExamPlan, type ExamPlanDb, type ExamPlanRow, type LegacyExamPlanDb } from './examplanimport';
import { readProgress, type Progress } from '../scripts/progress';
import type { KeyValueStorage } from '../scripts/storage';
import type { SessionState } from './supabaseclient';

export const IMPORTED_MARKER = '1';
export const DECLINED_MARKER = 'declined';

export const markerKey = (userId: string) => `${GUEST_IMPORT_MARKER_PREFIX}${userId}`;

/** What would come in, counted the way the importers will send it. */
export interface OfferContents {
  cards: number;
  examPlan: boolean;
}

export type OfferDecision =
  | { show: true; contents: OfferContents }
  | { show: false; reason: 'signed-out' | 'no-storage' | 'unreadable' | 'handled' | 'nothing' };

function contentsOf(progress: Progress, idMap: IdMap, today: string): OfferContents {
  let cards = 0;
  try {
    cards = importRows(progress, idMap, today).rows.length;
  } catch {
    cards = 0;
  }
  return { cards, examPlan: examPlanRow(progress.onboarding, today).ok };
}

/**
 * Show the offer only to a signed-in student whose marker is absent and who has something that can actually be
 * brought in: card rows that match published items, or an exam date the database would accept.
 * Unreadable storage hides the offer, because importing without the marker could repeat an import.
 */
export function offerDecision(
  session: SessionState,
  storage: KeyValueStorage | undefined,
  idMap: IdMap,
  today: string,
): OfferDecision {
  if (!session.signedIn || !session.userId) return { show: false, reason: 'signed-out' };
  if (!storage) return { show: false, reason: 'no-storage' };
  try {
    if (storage.getItem(markerKey(session.userId)) !== null) return { show: false, reason: 'handled' };
  } catch {
    return { show: false, reason: 'unreadable' };
  }
  const contents = contentsOf(readProgress(storage), idMap, today);
  if (!contents.cards && !contents.examPlan) return { show: false, reason: 'nothing' };
  return { show: true, contents };
}

/** "Not now": remembered for this account in this browser. Never overwrites an import. False if it can't be saved. */
export function declineOffer(storage: KeyValueStorage | undefined, userId: string): boolean {
  if (!storage || !userId) return false;
  try {
    if (storage.getItem(markerKey(userId)) === null) storage.setItem(markerKey(userId), DECLINED_MARKER);
    return true;
  } catch {
    return false;
  }
}

/** True when a `storage` event from another tab concerns this account's marker (or cleared all storage). */
export function isMarkerEvent(eventKey: string | null, userId: string): boolean {
  return eventKey === null || eventKey === markerKey(userId);
}

/** Runs `task` while holding a named lock (the browser's Web Locks API), so two tabs never import at once. */
export type LockRunner = <T>(name: string, task: () => Promise<T>) => Promise<T>;

export interface AcceptOptions {
  storage: KeyValueStorage | undefined;
  /** The signed-in account's ID from the session, never from a form. */
  userId: string;
  idMap: IdMap;
  today: string;
  cardsDb: GuestImportDb;
  plansDb: ExamPlanDb;
  /**
   * Reads made as the currently signed-in account. The database's existing RLS policies decide which rows are
   * visible; this adapter never supplies a user ID. It closes the small window where another tab's confirmed
   * database write is visible before its local completion marker arrives in this tab.
   */
  completionDb?: ImportCompletionDb;
  lock?: LockRunner;
  /**
   * Who the shared client is signed in as right now (read fresh from its session), or null when signed out.
   * The database writes as `auth.uid()`, not as `userId`, so another tab may have switched accounts since the
   * offer was shown. Checked inside the lock, right before anything is written.
   */
  currentUserId: () => Promise<string | null>;
}

export type AcceptOutcome =
  | { kind: 'done'; contents: OfferContents }
  /** An existing marker or nothing left to import stopped this request without database writes. */
  | { kind: 'handled'; reason: 'imported' | 'declined' | 'nothing' }
  | { kind: 'account-changed' }
  | { kind: 'error'; message: string };

/** The account ID in a session from the client (or an auth-state event), or null when there is none. */
export function sessionUserId(session: { user?: { id?: unknown } | null } | null | undefined): string | null {
  const id = session?.user?.id;
  return typeof id === 'string' && id !== '' ? id : null;
}

const RETRY = "that didn't work. please try again.";

type Completion = 'complete' | 'partial' | 'error';

/**
 * Check only the rows this device would import. A row from the signed-in account is enough for a card: importing
 * guest progress must not overwrite a newer review state. An exam plan must also retain the exact requested date.
 */
async function completionOf(
  db: ImportCompletionDb,
  progress: Progress,
  idMap: IdMap,
  today: string,
  wanted: OfferContents,
): Promise<Completion> {
  const candidate = examPlanRow(progress.onboarding, today);
  if (wanted.examPlan && !candidate.ok) return 'partial';

  let rows: GuestImportRow[] = [];
  if (wanted.cards) {
    try {
      rows = importRows(progress, idMap, today).rows;
    } catch {
      return 'partial';
    }
  }

  if (candidate.ok) {
    const plans = await db.readPlans(candidate.row.course);
    if (plans.error || !plans.data) return 'error';
    if (!plans.data.some((plan) => plan.course === candidate.row.course && plan.exam_date === candidate.row.exam_date)) {
      return 'partial';
    }
  }

  if (rows.length) {
    const cards = await db.readCards(rows.map((row) => row.item_id));
    if (cards.error || !cards.data) return 'error';
    const present = new Set(cards.data.map((card) => card.item_id));
    if (rows.some((row) => !present.has(row.item_id))) return 'partial';
  }

  return 'complete';
}

async function acceptLocked({
  storage, userId, idMap, today, cardsDb, plansDb, completionDb, currentUserId,
}: AcceptOptions): Promise<AcceptOutcome> {
  if (!storage || !userId) return { kind: 'error', message: RETRY };
  const key = markerKey(userId);
  try {
    // Checked again inside the lock: another tab may have finished while this one waited.
    const existing = storage.getItem(key);
    if (existing !== null) return { kind: 'handled', reason: existing === DECLINED_MARKER ? 'declined' : 'imported' };
  } catch {
    return { kind: 'error', message: RETRY };
  }
  // The client writes as whoever is signed in now. Anyone else: write nothing and mark nothing.
  if ((await currentUserId()) !== userId) return { kind: 'account-changed' };

  const progress = readProgress(storage);
  const wanted = contentsOf(progress, idMap, today);
  if (!wanted.cards && !wanted.examPlan) return { kind: 'handled', reason: 'nothing' };

  if (completionDb) {
    const completion = await completionOf(completionDb, progress, idMap, today, wanted);
    if (completion === 'error') return { kind: 'error', message: RETRY };
    // Reads and writes both use the shared signed-in client. Do not mark the old account after a switch that
    // happened while its RLS-scoped reads were in flight.
    if ((await currentUserId()) !== userId) return { kind: 'account-changed' };
    if (completion === 'complete') {
      try {
        storage.setItem(key, IMPORTED_MARKER);
      } catch {
        return { kind: 'error', message: RETRY };
      }
      return { kind: 'handled', reason: 'imported' };
    }
  }

  // The exam plan goes first: saving it again on a retry only rewrites the same date.
  if (wanted.examPlan) {
    const plan = await importExamPlan(plansDb, progress.onboarding, today);
    if (!plan.ok) return { kind: 'error', message: `${plan.message}.` };
    // Checked again after the plan's round trip, before the cards and the marker: another tab may have switched
    // accounts while it was in flight.
    if ((await currentUserId()) !== userId) return { kind: 'account-changed' };
  }

  if (wanted.cards) {
    const cards = await runGuestImport({ storage, db: cardsDb, userId, idMap });
    if (cards.imported === 0) return { kind: 'error', message: RETRY };
    // runGuestImport wrote the marker after the confirmed insert (or reported that the browser could not).
    return { kind: 'done', contents: { cards: cards.imported, examPlan: wanted.examPlan } };
  }

  try {
    storage.setItem(key, IMPORTED_MARKER);
  } catch {
    // The plan is saved; saving it again later is harmless.
  }
  return { kind: 'done', contents: { cards: 0, examPlan: true } };
}

/** "Bring it in": saves the exam plan and cards, then marks this account as imported. */
export async function acceptOffer(options: AcceptOptions): Promise<AcceptOutcome> {
  const run = () => acceptLocked(options).catch((): AcceptOutcome => ({ kind: 'error', message: RETRY }));
  if (!options.lock) return run();
  try {
    return await options.lock(`cueory-guest-import:${options.userId}`, run);
  } catch {
    return { kind: 'error', message: RETRY };
  }
}

/** The labels: what is on this device, and what came in. */
export function contentsWords({ cards, examPlan }: OfferContents): string {
  const parts = [
    ...(examPlan ? ['your exam date'] : []),
    ...(cards ? [`${cards} ${cards === 1 ? 'card' : 'cards'}`] : []),
  ];
  return parts.join(' and ');
}

/** The minimum of a supabase-js client these adapters use, so tests need no package or network. */
export interface ImportClient {
  from(table: 'review_state' | 'exam_plans'): {
    insert(rows: GuestImportRow[] | (ExamPlanRow & { user_id: string })): PromiseLike<{ error: { code?: string; message?: string } | null }>;
    update(patch: { exam_date: string }): {
      match(filter: { course: string; user_id: string }): {
        select(columns: 'user_id'): PromiseLike<{ data: { user_id: string }[] | null; error: { code?: string; message?: string } | null }>;
      };
    };
  };
}

type CompletionReply<Row> = { data: Row[] | null; error: { code?: string; message?: string } | null };

/** The two existing SELECT grants, intentionally without user_id: RLS supplies the signed-in account boundary. */
export interface ImportCompletionClient {
  from(table: 'exam_plans'): {
    select(columns: 'course,exam_date'): {
      eq(column: 'course', value: string): PromiseLike<CompletionReply<{ course: string; exam_date: string }>>;
    };
  };
  from(table: 'review_state'): {
    select(columns: 'item_id'): {
      in(column: 'item_id', values: string[]): PromiseLike<CompletionReply<{ item_id: string }>>;
    };
  };
}

export interface ImportCompletionDb {
  readPlans(course: string): Promise<CompletionReply<{ course: string; exam_date: string }>>;
  readCards(itemIds: string[]): Promise<CompletionReply<{ item_id: string }>>;
}

/** RLS-scoped reads for checking a completed import after another tab has released the shared lock. */
export function completionDbFrom(client: ImportCompletionClient): ImportCompletionDb {
  return {
    async readPlans(course) {
      return client.from('exam_plans').select('course,exam_date').eq('course', course);
    },
    async readCards(itemIds) {
      return client.from('review_state').select('item_id').in('item_id', itemIds);
    },
  };
}

/** review_state rows: a plain insert of the four columns students may set. */
export function cardsDbFrom(client: ImportClient): GuestImportDb {
  return {
    async insert(table, rows) {
      const { error } = await client.from(table).insert(rows);
      return { error: error ?? null };
    },
  };
}

/**
 * exam_plans "upsert" as insert, then update on a duplicate. PostgREST's upsert puts every sent column in
 * `do update set`, including `course`, but students may update only `exam_date` (column grant in the D-87
 * migration), so a real upsert would be refused. Row-level security limits the update to the student's own row, and
 * both writes name the account that accepted the offer.
 */
export function plansDbFrom(client: ImportClient, userId: string): LegacyExamPlanDb {
  return {
    async upsert(table, row) {
      const inserted = await client.from(table).insert({ course: row.course, exam_date: row.exam_date, user_id: userId });
      if (inserted.error?.code !== '23505') return { error: inserted.error ?? null };
      // Bound to the account that accepted the offer as well as the course (Codex P1 on #231): if another tab switched
      // accounts while the insert was in flight, row-level security now limits the update to the new account's row,
      // and the user_id filter makes it match nothing, so the import can never change another account's plan.
      const updated = await client.from(table).update({ exam_date: row.exam_date })
        .match({ course: row.course, user_id: userId }).select('user_id');
      if (updated.error) return { error: updated.error };
      // PostgREST can return no error when RLS prevents the UPDATE from touching any row.
      // Do not report success, or mark this account's import complete, unless one owned row changed.
      if (updated.data?.length !== 1 || updated.data[0]?.user_id !== userId) {
        return { error: { code: '42501' } };
      }
      return { error: null };
    },
  };
}
