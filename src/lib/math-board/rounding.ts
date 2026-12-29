/**
 * Rounding settings for the question pages: one choice per kind of answer. The defaults are the course's (nearest tenth
 * for pounds to kilograms, oral liquids and injections of 1 mL or more; nearest hundredth for injections under 1 mL;
 * whole numbers for drops per minute and mL per hour). A student changes them on the course page (/learn/math), never on a question; the choice is kept in this
 * browser (localStorage), and every read and write is wrapped so blocked storage never breaks the page.
 */

export type RoundMode = 'tenth' | 'hundredth' | 'whole';
export type RoundUnit = 'kg' | 'oral' | 'injUnder1' | 'inj1Up' | 'gtt' | 'mlhr';

export interface RoundRow {
  unit: RoundUnit;
  label: string;
  /** The choices for this row, the default first. */
  options: ReadonlyArray<{ mode: RoundMode; label: string }>;
}

export const ROUNDING_ROWS: readonly RoundRow[] = [
  { unit: 'kg', label: 'Weight, lb to kg', options: [{ mode: 'tenth', label: 'Nearest tenth' }, { mode: 'hundredth', label: 'Nearest hundredth' }, { mode: 'whole', label: 'Whole number' }] },
  { unit: 'oral', label: 'Oral liquid doses', options: [{ mode: 'tenth', label: 'Nearest tenth' }, { mode: 'hundredth', label: 'Nearest hundredth' }, { mode: 'whole', label: 'Whole mL' }] },
  { unit: 'injUnder1', label: 'Injections under 1 mL', options: [{ mode: 'hundredth', label: 'Nearest hundredth' }, { mode: 'tenth', label: 'Nearest tenth' }] },
  { unit: 'inj1Up', label: 'Injections 1 mL and up', options: [{ mode: 'tenth', label: 'Nearest tenth' }, { mode: 'hundredth', label: 'Nearest hundredth' }] },
  { unit: 'gtt', label: 'Drops per minute', options: [{ mode: 'whole', label: 'Whole number' }, { mode: 'tenth', label: 'Nearest tenth' }] },
  { unit: 'mlhr', label: 'mL per hour', options: [{ mode: 'whole', label: 'Whole number' }, { mode: 'tenth', label: 'Nearest tenth' }] },
];

export type RoundingSettings = Record<RoundUnit, RoundMode>;

export const DEFAULT_ROUNDING: RoundingSettings = Object.fromEntries(ROUNDING_ROWS.map((r) => [r.unit, r.options[0]!.mode])) as RoundingSettings;

/** The browser key. Listed in src/config/storage-keys.ts and described on /privacy. */
export const ROUNDING_STORAGE_KEY = 'cueory-math-rounding';

const DECIMALS: Record<RoundMode, number> = { whole: 0, tenth: 1, hundredth: 2 };

/** Rounds half up (the way a nurse rounds) to the mode, correcting binary noise such as 1.005. */
export function roundTo(value: number, mode: RoundMode): number {
  const f = 10 ** DECIMALS[mode];
  const scaled = Math.round((Math.abs(value) * f) * (1 + Number.EPSILON * 8) + 1e-9);
  return (Math.sign(value) * scaled) / f;
}

/** The number as text with exactly the decimals the mode asks for ("10.0" for a tenth, "31" for whole). */
export function formatRounded(value: number, mode: RoundMode): string {
  return roundTo(value, mode).toFixed(DECIMALS[mode]);
}

export function roundFor(unit: RoundUnit, value: number, settings: RoundingSettings = DEFAULT_ROUNDING): number {
  return roundTo(value, settings[unit]);
}

/** Which row an oral or injection dose falls in: injections under 1 mL use the hundredth row. */
export function injectionUnit(mL: number): RoundUnit {
  return mL < 1 ? 'injUnder1' : 'inj1Up';
}

/**
 * The number a student typed, or null when it is not a well-formed number. A period is the only decimal mark. A comma is
 * accepted only as a thousands separator: groups of exactly three digits after the first group ("1,000", "12,500.5").
 * Anything else ("1,0", "1,00", "1,0000", ",5") is malformed, never read as a different number.
 */
export function parseTyped(typed: string): number | null {
  const t = typed.trim();
  const grouped = /^-?\d{1,3}(,\d{3})+(\.\d*)?$/.test(t);
  if (!grouped && !/^-?(\d+\.?\d*|\.\d+)$/.test(t)) return null;
  return parseFloat(grouped ? t.replace(/,/g, '') : t);
}

/** True when something was typed and it is not a well-formed number (the page says "check the number format"). */
export function isBadNumberFormat(typed: string): boolean {
  return typed.trim() !== '' && parseTyped(typed) === null;
}

/** True when what was typed equals the target rounded the course's way (typed zeros after the point do not matter). */
export function sameAnswer(typed: string, target: number, mode: RoundMode): boolean {
  const value = parseTyped(typed);
  return value !== null && Math.abs(value - roundTo(target, mode)) < 1e-9;
}

function isMode(v: unknown, row: RoundRow): v is RoundMode {
  return typeof v === 'string' && row.options.some((o) => o.mode === v);
}

/** Cleans anything read from storage: unknown units and choices fall back to the defaults. */
export function sanitizeRounding(raw: unknown): RoundingSettings {
  const out: RoundingSettings = { ...DEFAULT_ROUNDING };
  if (!raw || typeof raw !== 'object') return out;
  for (const row of ROUNDING_ROWS) {
    const v = (raw as Record<string, unknown>)[row.unit];
    if (isMode(v, row)) out[row.unit] = v;
  }
  return out;
}

type StorageLike = Pick<Storage, 'getItem' | 'setItem'>;

function browserStorage(): StorageLike | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null; // some browsers throw just for touching localStorage
  }
}

export function loadRounding(storage: StorageLike | null = browserStorage()): RoundingSettings {
  try {
    const text = storage?.getItem(ROUNDING_STORAGE_KEY);
    return text ? sanitizeRounding(JSON.parse(text)) : { ...DEFAULT_ROUNDING };
  } catch {
    return { ...DEFAULT_ROUNDING };
  }
}

export function saveRounding(settings: RoundingSettings, storage: StorageLike | null = browserStorage()): boolean {
  try {
    if (!storage) return false;
    storage.setItem(ROUNDING_STORAGE_KEY, JSON.stringify(settings));
    return true;
  } catch {
    return false;
  }
}
