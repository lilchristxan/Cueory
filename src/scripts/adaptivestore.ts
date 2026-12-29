/**
 * Adaptive progress on this device (D-pending, Christian 2026-11-29): one small, versioned record in the browser's local
 * storage that holds only which practice questions were answered right or wrong, and when. It never holds a question,
 * an answer a student typed, or anything about who they are, and it is never sent to us. Every course can use it.
 * The adaptive engine (src/islands/adaptive-learning) is rebuilt from these events whenever a page needs a suggestion.
 *
 * Pure functions on plain objects, so every rule is unit tested (tests/unit/adaptive-store.test.ts). Reading never
 * throws: anything unreadable is dropped, event by event, and blocked storage simply means nothing is remembered.
 */
import type { KeyValueStorage } from './storage';

export const ADAPTIVE_STORAGE_KEY = 'cueory-adaptive';
export const ADAPTIVE_VERSION = 1;

/** The five thinking levels the engine uses, lowest first (kept here so the store has no imports beyond storage). */
export const ADAPTIVE_LEVELS = ['remember', 'understand', 'apply', 'analyze', 'evaluate'] as const;
export type AdaptiveLevel = (typeof ADAPTIVE_LEVELS)[number];

/** Ways a question can be asked, matching the engine's technique names. */
export const ADAPTIVE_TECHNIQUES = ['flashcards', 'label it', 'matching', 'fill in the blank', 'learning questions', 'case questions'] as const;
export type AdaptiveTechnique = (typeof ADAPTIVE_TECHNIQUES)[number];

/** One answered practice question: where it belongs, which item, right or wrong, and when. */
export interface AdaptiveEvent {
  course: string;
  module: string;
  lesson: string;
  concept: string;
  level: AdaptiveLevel;
  /** The practice item's id, so a repeat of the same item is never counted as new evidence. */
  item: string;
  /** Which practice activity asked it (such as "quiz"), so a review can open the same activity. */
  activity?: string;
  correct: boolean;
  /** The local calendar day, YYYY-MM-DD. */
  day: string;
  /** The moment it was answered, in milliseconds. */
  at: number;
  technique?: AdaptiveTechnique;
  /** How many options a multiple-choice item showed (2 to 8). */
  options?: number;
}

/**
 * One lesson's latest unit pre-test result: how many pre-test questions of that lesson were asked, how many were
 * answered right, and the local day. Counts only: never a question, an answer or an item id. A retake replaces the
 * lesson's row. Whether a lesson counts as mastered is decided by src/islands/adaptive-learning/pretest.ts.
 */
export interface PretestRow {
  /** Lowercase lesson id such as "m05-l02". */
  lesson: string;
  asked: number;
  right: number;
  /** The local calendar day, YYYY-MM-DD. */
  day: string;
}

export interface AdaptiveRecord {
  version: typeof ADAPTIVE_VERSION;
  events: AdaptiveEvent[];
  /** Latest pre-test result per lesson. Left out when there is none. */
  pretests?: PretestRow[];
}

/** The most pre-test questions one lesson can have been asked in a run. */
export const MAX_PRETEST_ASKED = 20;
/** The most lessons whose pre-test result is kept. */
export const MAX_PRETEST_ROWS = 300;

/** Ids are lowercase words, digits and hyphens, like every other id the site stores. */
const ID = /^[a-z0-9-]{1,64}$/;
/** The most events kept in all, and the most kept for one item: what was practised most recently wins. */
export const MAX_EVENTS = 2000;
export const MAX_PER_ITEM = 12;
const EARLIEST_AT = Date.UTC(2020, 0, 1);
const LATEST_AT = Date.UTC(2100, 0, 1);

export const emptyAdaptive = (): AdaptiveRecord => ({ version: ADAPTIVE_VERSION, events: [] });

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** A real calendar day written YYYY-MM-DD, from 2020 to 2100. */
export function isStudyDay(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number) as [number, number, number];
  if (year < 2020 || year > 2100) return false;
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

/** One event from untrusted data, or null when any part is missing or wrong. Unknown fields are dropped. */
export function cleanEvent(value: unknown): AdaptiveEvent | null {
  if (!isRecord(value)) return null;
  const { course, module, lesson, concept, level, item, activity, correct, day, at, technique, options } = value;
  const ids = [course, module, lesson, concept, item];
  if (!ids.every((id): id is string => typeof id === 'string' && ID.test(id))) return null;
  if (!ADAPTIVE_LEVELS.includes(level as AdaptiveLevel) || typeof correct !== 'boolean' || !isStudyDay(day)) return null;
  if (typeof at !== 'number' || !Number.isFinite(at) || at < EARLIEST_AT || at > LATEST_AT) return null;
  const event: AdaptiveEvent = {
    course: course as string, module: module as string, lesson: lesson as string, concept: concept as string,
    level: level as AdaptiveLevel, item: item as string, correct, day, at: Math.floor(at),
  };
  if (typeof activity === 'string' && ID.test(activity)) event.activity = activity;
  if (ADAPTIVE_TECHNIQUES.includes(technique as AdaptiveTechnique)) event.technique = technique as AdaptiveTechnique;
  if (typeof options === 'number' && Number.isInteger(options) && options >= 2 && options <= 8) event.options = options;
  return event;
}

/** One pre-test row from untrusted data, or null when any part is missing or wrong. Unknown fields are dropped. */
export function cleanPretestRow(value: unknown): PretestRow | null {
  if (!isRecord(value)) return null;
  const { lesson, asked, right, day } = value;
  if (typeof lesson !== 'string' || !ID.test(lesson) || !isStudyDay(day)) return null;
  if (typeof asked !== 'number' || !Number.isInteger(asked) || asked < 1 || asked > MAX_PRETEST_ASKED) return null;
  if (typeof right !== 'number' || !Number.isInteger(right) || right < 0 || right > asked) return null;
  return { lesson, asked, right, day };
}

/** At most one row per lesson (the last one listed wins) and at most MAX_PRETEST_ROWS rows. */
export function cleanPretests(value: unknown): PretestRow[] {
  if (!Array.isArray(value)) return [];
  const byLesson = new Map<string, PretestRow>();
  for (const candidate of value.slice(-MAX_PRETEST_ROWS * 2)) {
    const row = cleanPretestRow(candidate);
    if (row) { byLesson.delete(row.lesson); byLesson.set(row.lesson, row); }
  }
  return [...byLesson.values()].slice(-MAX_PRETEST_ROWS);
}

const itemKey = (event: AdaptiveEvent) => [event.course, event.lesson, event.concept, event.level, event.item].join('|');

/**
 * Oldest first. Per item it keeps at most MAX_PER_ITEM events without rewriting the item's history: the first attempt
 * ever (the independent evidence the mastery model reads) and the latest one (where the student stands now) always stay,
 * and of the other attempts it keeps the first one on each study day, newest days first (a same-day retry adds no spacing, a later day's first try is a review).
 * So trimming never turns a first wrong answer into a first-try success. Over MAX_EVENTS in all, it drops whole item histories,
 * the one practised longest ago first: cutting single events would lose first attempts and keep their later retries.
 */
export function capEvents(events: readonly AdaptiveEvent[]): AdaptiveEvent[] {
  const sorted = [...events].sort((a, b) => a.at - b.at);
  const byItem = new Map<string, AdaptiveEvent[]>();
  for (const event of sorted) {
    const key = itemKey(event);
    const list = byItem.get(key);
    if (list) list.push(event);
    else byItem.set(key, [event]);
  }
  const keep = new Set<AdaptiveEvent>();
  for (const list of byItem.values()) {
    if (list.length <= MAX_PER_ITEM) {
      list.forEach((event) => keep.add(event));
      continue;
    }
    const [first, ...rest] = list as [AdaptiveEvent, ...AdaptiveEvent[]];
    const seenDays = new Set<string>([first.day]);
    const dayFirsts: AdaptiveEvent[] = [];
    const retries: AdaptiveEvent[] = [];
    for (const event of rest) {
      if (seenDays.has(event.day)) retries.push(event);
      else { seenDays.add(event.day); dayFirsts.push(event); }
    }
    const latest = list[list.length - 1]!;
    // The latest answer always stays too: it is where the student stands now (a same-day correction included).
    const chosen = new Set<AdaptiveEvent>([first, latest]);
    // Then the newest review days, then (only if room is left) the newest same-day retries.
    for (const event of [...dayFirsts.reverse(), ...retries.reverse()]) {
      if (chosen.size >= MAX_PER_ITEM) break;
      chosen.add(event);
    }
    chosen.forEach((event) => keep.add(event));
  }
  const kept = sorted.filter((event) => keep.has(event));
  if (kept.length <= MAX_EVENTS) return kept;

  // One entry per item, in the order of its latest answer: each is moved to the end as a later event turns up.
  const sizes = new Map<string, number>();
  for (const event of kept) {
    const key = itemKey(event);
    const count = (sizes.get(key) ?? 0) + 1;
    sizes.delete(key);
    sizes.set(key, count);
  }
  let excess = kept.length - MAX_EVENTS;
  for (const [key, count] of sizes) {
    if (excess <= 0) break;
    sizes.delete(key);
    excess -= count;
  }
  return kept.filter((event) => sizes.has(itemKey(event)));
}

/** The record from its stored text. Anything missing, unknown or invalid is dropped, never guessed. */
export function parseAdaptive(text: string | null | undefined): AdaptiveRecord {
  if (!text) return emptyAdaptive();
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return emptyAdaptive();
  }
  if (!isRecord(data) || data.version !== ADAPTIVE_VERSION || !Array.isArray(data.events)) return emptyAdaptive();
  // Look at no more than twice the cap, so an oversized or hostile value costs little to read.
  const events = data.events.slice(-MAX_EVENTS * 2).map(cleanEvent).filter((event): event is AdaptiveEvent => event !== null);
  const pretests = cleanPretests(data.pretests);
  return { version: ADAPTIVE_VERSION, events: capEvents(events), ...(pretests.length ? { pretests } : {}) };
}

export const isEmptyAdaptive = (record: AdaptiveRecord): boolean => record.events.length === 0 && !record.pretests?.length;

/** What this browser has saved. Missing or blocked storage gives an empty record. */
export function readAdaptive(storage: KeyValueStorage | undefined): AdaptiveRecord {
  try {
    return parseAdaptive(storage?.getItem(ADAPTIVE_STORAGE_KEY));
  } catch {
    return emptyAdaptive();
  }
}

/** Saves the record (removing it when empty). False when the browser won't keep it. */
export function saveAdaptive(storage: KeyValueStorage | undefined, record: AdaptiveRecord): boolean {
  if (!storage) return false;
  try {
    if (isEmptyAdaptive(record)) storage.removeItem(ADAPTIVE_STORAGE_KEY);
    else {
      const pretests = cleanPretests(record.pretests);
      storage.setItem(ADAPTIVE_STORAGE_KEY, JSON.stringify({
        version: ADAPTIVE_VERSION, events: capEvents(record.events), ...(pretests.length ? { pretests } : {}),
      }));
    }
    return true;
  } catch {
    return false;
  }
}

/** Adds one answered question to what is saved. Returns the new record, or null when the event is invalid or unsaved. */
export function recordAdaptiveEvent(storage: KeyValueStorage | undefined, event: AdaptiveEvent): AdaptiveRecord | null {
  const clean = cleanEvent(event);
  if (!clean) return null;
  const before = readAdaptive(storage);
  const next: AdaptiveRecord = {
    version: ADAPTIVE_VERSION, events: capEvents([...before.events, clean]), ...(before.pretests ? { pretests: before.pretests } : {}),
  };
  return saveAdaptive(storage, next) ? next : null;
}

/** Removes everything this store keeps. False when the browser refused. */
export function clearAdaptive(storage: KeyValueStorage | undefined): boolean {
  if (!storage) return false;
  try {
    storage.removeItem(ADAPTIVE_STORAGE_KEY);
    return true;
  } catch {
    return false;
  }
}
