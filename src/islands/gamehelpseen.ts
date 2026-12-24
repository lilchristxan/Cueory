/**
 * Lightweight "seen" helpers for the daily games' how-to-play dialog (issue #736).
 * Kept separate from gamehelpcontent.ts so the help prose and game imports load lazily
 * only when the player opens help (or preloads it on pointer/focus).
 */
import type { KeyValueStorage } from '../scripts/storage';
import { GAME_HELP_STORAGE_KEY } from './gamehelpkeys';

export { GAME_HELP_STORAGE_KEY };

/** The four daily games, by their ids in src/config/games.ts. */
export const HELP_GAMES = ['vialo', 'triage', 'cueword', 'suture'] as const;
export type HelpGame = (typeof HELP_GAMES)[number] | 'pulse';

/** Which help text to show. Word path has two board formats, so it has two texts but one "seen" mark. */
export type HelpTopic = HelpGame | 'suture-search';

/** Maps each help topic to the game id stored under cueory-game-help-seen. */
export const TOPIC_GAME: Readonly<Record<HelpTopic, HelpGame>> = Object.freeze({
  vialo: 'vialo',
  triage: 'triage',
  cueword: 'cueword',
  suture: 'suture',
  pulse: 'pulse',
  'suture-search': 'suture',
});

const VALID_HELP_GAMES: readonly string[] = ['pulse', ...HELP_GAMES];

/** Only known game ids are kept; anything else in the saved value is ignored. */
export function parseHelpSeen(raw: string | null | undefined): Set<HelpGame> {
  if (!raw) return new Set();
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return new Set();
  }
  if (!Array.isArray(value)) return new Set();
  return new Set(value.filter((id): id is HelpGame => VALID_HELP_GAMES.includes(id as string)));
}

export function helpSeen(storage: KeyValueStorage | undefined, game: HelpGame): boolean {
  try {
    const seen = parseHelpSeen(storage?.getItem(GAME_HELP_STORAGE_KEY));
    if (seen.has(game)) return true;
    if (game === 'vialo' && seen.has('pulse')) return true;
    return false;
  } catch {
    return false;
  }
}

/** Remembers that this game's rules were seen. Blocked storage is ignored: the card just shows again next visit. */
export function markHelpSeen(storage: KeyValueStorage | undefined, game: HelpGame): void {
  try {
    const seen = parseHelpSeen(storage?.getItem(GAME_HELP_STORAGE_KEY));
    if (seen.has(game)) return;
    seen.add(game);
    if (game === 'vialo') seen.add('pulse');
    storage?.setItem(GAME_HELP_STORAGE_KEY, JSON.stringify(VALID_HELP_GAMES.filter((id) => seen.has(id as HelpGame))));
  } catch {
    // Not remembered.
  }
}
