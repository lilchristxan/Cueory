/**
 * How big a page may be. The database refuses a page whose JSON is over 1 MB as Postgres writes it out
 * (`pages_doc_size check (octet_length(doc::text) <= 1048576)` in
 * supabase/migrations/20261218090000_notebooks_pages_clips.sql); tests/unit/notebook-docsize.test.ts keeps the two equal.
 */
export const MAX_PAGE_DOC_BYTES = 1_048_576;

const encoder = new TextEncoder();

/**
 * The size in bytes of `value` written out the way Postgres writes jsonb as text: like JSON.stringify, plus one space
 * after each ':' and ',' between members ({"a": 1, "b": [1, 2]}). Strings are measured as JSON writes them (UTF-8).
 */
export function jsonbTextBytes(value: unknown): number {
  if (value === null || value === undefined) return 4;
  if (typeof value === 'string') return encoder.encode(JSON.stringify(value)).length;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value).length;
  if (Array.isArray(value)) {
    if (value.length === 0) return 2;
    return 2 + value.reduce((total: number, item) => total + jsonbTextBytes(item), 0) + (value.length - 1) * 2;
  }
  if (typeof value === 'object') {
    const entries = Object.entries(value).filter(([, item]) => item !== undefined);
    if (entries.length === 0) return 2;
    return 2 + entries.reduce((total, [key, item]) => total + jsonbTextBytes(key) + 2 + jsonbTextBytes(item), 0) + (entries.length - 1) * 2;
  }
  return 0;
}

/** Will this page's JSON fit in the database? */
export function fitsOnPage(doc: unknown): boolean {
  return jsonbTextBytes(doc) <= MAX_PAGE_DOC_BYTES;
}
