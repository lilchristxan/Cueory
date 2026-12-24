/**
 * The formula guard of the older CSV files (docs/proposals/one-study-app.md, section 3.4): an apostrophe in front of a cell
 * that a spreadsheet could run. One that is part of the text gets one more, so it is not taken for the guard.
 *
 * The older flashcards and fill-in files never had it, so a guarded file says so in its header, in the way `csv.ts` writes
 * and reads. A file with nothing to guard keeps the older header.
 */
export const GUARDED = { flashcards: 'Front', quiz: 'Question', 'fill-in': 'An apostrophe before = + - or @ is not part of the line' } as const;

const GUARD = /^'*[=+\-@\t\r]/;
const OWN_APOSTROPHE = /^'+[=+\-@\t\r]/;

export const needsGuard = (value: string): boolean => GUARD.test(value);
export const hasOwnApostrophe = (value: string): boolean => OWN_APOSTROPHE.test(value);
export const guardCell = (value: string): string => (GUARD.test(value) ? `'${value}` : value);
/** Takes off what `guardCell` put in front. */
export const unguardCell = (value: string): string => (OWN_APOSTROPHE.test(value) ? value.slice(1) : value);
