import { FLAG_CONTEXT_KEYS, FLAG_PAGE_URL_MAX, FLAG_PAGE_URL_PATTERN } from './flagshape';
import type { FlagContext } from './flagcontext';

/** Report validation only. Sending, account checks and rate limits belong to the server. */
export const REASONS = ['wrong-fact', 'typo', 'confusing', 'broken', 'other'] as const;
export type Reason = typeof REASONS[number];
export interface FlagReport {
  page: string;
  itemId?: string;
  itemVersionId?: string;
  reason: Reason;
  comment: string;
  /** Exact address the report was sent from (origin + path + plain anchor), from flagPageUrl. */
  pageUrl?: string;
  /** Device details from buildFlagContext, collected when the student sends. */
  context?: FlagContext;
}
export interface FlagProblem { field: keyof FlagReport; message: string }
export type CheckedReport = { ok: true; report: FlagReport } | { ok: false; problems: FlagProblem[] };

const words: Record<Reason, string> = {
  'wrong-fact': 'A wrong fact', typo: 'A typo', confusing: 'Something confusing',
  broken: 'Something broken', other: 'Something else',
};
export function reasonInWords(reason: Reason): string { return words[reason]; }

function cleanComment(comment: string): string {
  return comment.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0009\u000b-\u001f\u007f-\u009f]/g, '').trim();
}
/** Shown beside the comment field: Terms prohibit patient information, and reports are free text. */
export const PATIENT_INFO_WARNING = "Please don't include patient names, dates of birth, medical record numbers, or other details that could identify a real person.";

export function charactersLeft(comment: string): number {
  return Math.max(0, 1_000 - [...cleanComment(comment)].length);
}

export function checkReport(input: unknown): CheckedReport {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return { ok: false, problems: [{ field: 'page', message: 'The report needs this page’s address.' }] };
  }
  const { page, itemId, itemVersionId, reason, comment, pageUrl, context } = input as Record<string, unknown>;
  const problems: FlagProblem[] = [];
  if (typeof page !== 'string' || page.length > 200 || !/^\/[a-z0-9/_.-]*$/i.test(page) || page.includes('//') || page.includes('..')) {
    problems.push({ field: 'page', message: 'Use a path on this site, up to 200 characters, without a query, fragment or doubled slashes or dots.' });
  }
  if (itemId !== undefined && (typeof itemId !== 'string' || !/^[a-z0-9_-]{1,80}$/i.test(itemId))) {
    problems.push({ field: 'itemId', message: 'Use an item id of 1 to 80 letters, numbers, hyphens or underscores.' });
  }
  if (itemVersionId !== undefined && (typeof itemVersionId !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(itemVersionId))) {
    problems.push({ field: 'itemVersionId', message: 'Use a valid uuid for the item version.' });
  }
  if (typeof reason !== 'string' || !REASONS.includes(reason as Reason)) {
    problems.push({ field: 'reason', message: 'Choose what is wrong.' });
  }
  if (pageUrl !== undefined && (typeof pageUrl !== 'string' || pageUrl.length > FLAG_PAGE_URL_MAX || !FLAG_PAGE_URL_PATTERN.test(pageUrl))) {
    problems.push({ field: 'pageUrl', message: 'the page address could not be read.' });
  }
  if (context !== undefined && !isFlagContext(context)) {
    problems.push({ field: 'context', message: 'the device details could not be read.' });
  }
  const cleaned = typeof comment === 'string' ? cleanComment(comment) : '';
  if (typeof comment !== 'string') problems.push({ field: 'comment', message: 'Write the comment as text.' });
  else if ([...cleaned].length > 1_000) problems.push({ field: 'comment', message: 'Keep the comment to 1,000 characters or fewer.' });
  else if (reason === 'other' && !cleaned) problems.push({ field: 'comment', message: 'Add a comment for something else.' });
  if (problems.length) return { ok: false, problems };
  return {
    ok: true,
    report: {
      page: page as string,
      ...(itemId === undefined ? {} : { itemId: itemId as string }),
      ...(itemVersionId === undefined ? {} : { itemVersionId: itemVersionId as string }),
      reason: reason as Reason, comment: cleaned,
      ...(pageUrl === undefined ? {} : { pageUrl: pageUrl as string }),
      ...(context === undefined ? {} : { context: context as FlagContext }),
    },
  };
}

/** Exactly the listed keys, each a short string, number or boolean (the database checks the same). */
/** Control characters, C0 and C1 (U+0000 to U+001F, U+007F to U+009F): never in a device detail (the database refuses them too). */
const CONTROL = /[\u0000-\u001f\u007f-\u009f]/;

export function isFlagContext(value: unknown): value is FlagContext {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const record = value as Record<string, unknown>;
  const keys = Object.keys(record);
  if (keys.length !== FLAG_CONTEXT_KEYS.length || !FLAG_CONTEXT_KEYS.every(key => key in record)) return false;
  return FLAG_CONTEXT_KEYS.every(key => {
    const item = record[key];
    return typeof item === 'boolean' || (typeof item === 'number' && Number.isFinite(item)) || (typeof item === 'string' && item.length <= 80 && !CONTROL.test(item));
  });
}
