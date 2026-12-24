/**
 * The formula guard of the older CSV files (docs/proposals/one-study-app.md, section 3.4): an apostrophe in front of a cell
 * that a spreadsheet could run. One that is part of the text gets one more, so it is not taken for the guard.
 */
const GUARD = /^'*[=+\-@\t\r]/;
const OWN_APOSTROPHE = /^'+[=+\-@\t\r]/;

export const needsGuard = (value: string): boolean => GUARD.test(value);
export const guardCell = (value: string): string => (GUARD.test(value) ? `'${value}` : value);
/** Takes off what `guardCell` put in front. */
export const unguardCell = (value: string): string => (OWN_APOSTROPHE.test(value) ? value.slice(1) : value);
/** For a writer that guards its own cells and only misses an apostrophe that is part of the text. */
export const keepApostrophe = (value: string): string => (OWN_APOSTROPHE.test(value) ? `'${value}` : value);
