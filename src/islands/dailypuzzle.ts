/**
 * Today's real puzzle and theme for the daily games (D-61). The database function `daily_puzzle`
 * (supabase/migrations/20261229043000_daily_puzzles.sql) gives out one game's puzzle for one date, only while it is that
 * date somewhere on Earth, and puzzlefeed.ts checks it again here.
 *
 * Anything else means the game plays its sample exactly as it does without a database, and nothing is said about it: no
 * database address in this build (then nothing is ever requested), a database that is asleep, slow or failing, a day with
 * nothing loaded, or an answer that doesn't pass the check.
 *
 * Nothing is requested either on a page the build left without its theme line (`data-day-theme`): the live build leaves
 * it out until `realPuzzlesOpen` (src/config/site.ts) is turned on, with the privacy page's sentence about it.
 */
import { localDay } from './gameresults';
import { dayNumber } from './pulse';
import type { DayTheme } from './puzzlefeed';
import { supabaseSettings, type SupabaseEnabled } from './supabaseenv';

/** What a page asks for: one game's puzzle with the day's theme, or the theme alone. */
export type DayFeed = 'pulse' | 'cueword' | 'suture' | 'hello-cards' | 'theme';

interface Today {
  theme?: DayTheme;
  /** Each carries `day` (dayNumber), so puzzleForDay picks it on its own day and never on another. */
  puzzles: readonly { day: number }[];
}
const SAMPLE_DAY: Today = { puzzles: [] };

const settings = supabaseSettings({
  PUBLIC_SUPABASE_URL: import.meta.env.PUBLIC_SUPABASE_URL,
  PUBLIC_SUPABASE_PUBLISHABLE_KEY: import.meta.env.PUBLIC_SUPABASE_PUBLISHABLE_KEY,
});

/** Whether this page has a database to ask, and may ask it. */
export const hasDayPuzzles = (): boolean =>
  settings.enabled && typeof document !== 'undefined' && document.querySelector('[data-day-theme]') !== null;

/** The longest a game waits for its puzzle before it plays the sample. */
export const DAY_WAIT_MS = 2500;

async function ask({ url, key }: SupabaseEnabled, feed: DayFeed, now: Date): Promise<Today> {
  const date = localDay(now);
  // A plain read with the public key: no sign-in, no cookie, nothing about the visitor. The key goes in `apikey` only
  // (https://supabase.com/docs/guides/getting-started/api-keys).
  const reply = await fetch(`${url}/rest/v1/rpc/daily_puzzle?game=${feed}&day=${date}`, { headers: { apikey: key } });
  // An error comes back as an object, never a list.
  const rows: unknown = await reply.json();
  if (!Array.isArray(rows) || rows.length === 0) return SAMPLE_DAY;
  const { acceptPuzzle, acceptTheme } = await import('./puzzlefeed');
  const day = dayNumber(now);
  return {
    theme: rows.map((row) => acceptTheme(row, date)).find((theme) => theme !== undefined),
    puzzles: rows.flatMap((row) => {
      const checked = acceptPuzzle(row, date);
      if (!checked.ok || checked.game !== feed) return [];
      const own: object[] = checked.game === 'hello-cards' ? checked.puzzle.starters : [checked.puzzle];
      return own.map((puzzle) => ({ ...puzzle, day }));
    }),
  };
}

const asked = new Map<string, Promise<Today>>();

/** Today's puzzle and theme. Asked once per page, day and game, whoever needs it, and never again after a failure. */
export function loadToday(feed: DayFeed, now: Date = new Date()): Promise<Today> {
  if (!settings.enabled || !hasDayPuzzles()) return Promise.resolve(SAMPLE_DAY);
  const key = `${feed} ${localDay(now)}`;
  let today = asked.get(key);
  if (!today) {
    const late = new Promise<Today>((resolve) => { setTimeout(resolve, DAY_WAIT_MS, SAMPLE_DAY); });
    today = Promise.race([ask(settings, feed, now), late]).catch(() => SAMPLE_DAY);
    asked.set(key, today);
  }
  return today;
}

/** The samples with today's real puzzle beside them, for the games' own pick (puzzleForDay). */
export async function dayPuzzles<T>(feed: DayFeed, samples: readonly T[], now?: Date): Promise<T[]> {
  return [...samples, ...((await loadToday(feed, now)).puzzles as readonly unknown[] as readonly T[])];
}

/**
 * Fills the page's theme line: `data-day-theme` names what the page asks for, and `data-day-occasion` also asks for what
 * the day marks. On a day without a theme the line stays hidden.
 */
export async function showDayTheme(root: ParentNode): Promise<void> {
  for (const line of root.querySelectorAll<HTMLElement>('[data-day-theme]')) {
    const { theme } = await loadToday(line.dataset.dayTheme as DayFeed);
    if (!theme) continue;
    line.textContent = 'dayOccasion' in line.dataset && theme.occasion ? `${theme.theme} · ${theme.occasion}` : theme.theme;
    line.hidden = false;
  }
}
