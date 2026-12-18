/**
 * Every browser storage key Cueory uses, in one list: its name, where the browser keeps it, what it holds and why.
 * Delete-my-account clears from this list (src/islands/deleteaccount.ts), and tests/unit/privacy-keys.test.ts checks
 * that /privacy names every key here. Adding a key: add it here, describe it on /privacy, and the tests do the rest.
 *
 * Names come from the module that uses each key, so this list can never spell one differently.
 */
import { ADAPTIVE_STORAGE_KEY } from '../scripts/adaptivestore';
import { BREAK_STORAGE_KEY } from '../scripts/breakstore';
import { NOTE_SOUND_STORAGE_KEY } from '../scripts/notesound';
import { legacyStarsKey, PROGRESS_STORAGE_KEY } from '../scripts/progress';
import { ANATOMY_BOOKMARKS_STORAGE_KEY } from '../islands/anatomybookmarks';
import { PROMO_STORAGE_KEY } from '../scripts/promo';
import { RESUME_STORAGE_KEY } from '../scripts/resume';
import { SIGNUP_POPUP_STORAGE_KEY } from '../scripts/signuppopup';
import { THEME_STORAGE_KEY } from '../scripts/theme';
import { STORAGE_KEY as TACHYYY_STORAGE_KEY } from '../islands/tachyyymode';
import { CROSSWORD_SETTINGS_KEY } from '../islands/cuewordkeys';
import { ROUNDING_STORAGE_KEY } from '../lib/math-board/rounding';
import { KEYS_KEY as CALC_KEYS_KEY, POS_KEY as CALC_POS_KEY } from '../lib/math-board/calcdock';
import { PILLO_HARD_MODE_STORAGE_KEY, VIALO_HARD_MODE_STORAGE_KEY } from '../islands/vialokeys';
import { STATS_STORAGE_KEY, SUDOKU_STATS_STORAGE_KEY } from '../islands/gameresults';
import { PICCLINE_SAVE_KEY } from '../islands/picclinesave';
import { CROSSWORD_SAVE_KEY, SUDOKU_SAVE_KEY, VIALO_SAVE_KEY } from '../islands/gamesavekeys';
import { GAME_SETTINGS_STORAGE_KEY } from '../islands/gamesettings';
import { GAME_HELP_STORAGE_KEY } from '../islands/gamehelpkeys';
import { GUEST_IMPORT_MARKER_PREFIX } from '../islands/guestimportrun';
import { HOME_TIP_STORAGE_KEY } from '../islands/home-screen-tip';
import { LAST_WELCOME_STORAGE_KEY, VISIT_STORAGE_KEY } from '../islands/stickynotekeys';
import { SUDOKU_SETTINGS_KEY } from '../islands/sudoku';
import { SURVEY_STORAGE_KEYS } from '../islands/surveykeys';
import {
  AUTH_STORAGE_KEY, PKCE_FLOW_LIST_STORAGE_KEY, PKCE_VERIFIER_STORAGE_KEY, pkceFlowStorageKey,
} from '../islands/supabaseclient';

export type StorageGroup = 'study' | 'games' | 'reminders' | 'offline' | 'signin';

/** The headings /privacy lists keys under, in order, with how a visitor clears each group. */
export const storageGroups: readonly { id: StorageGroup; title: string; clear: string }[] = [
  { id: 'study', title: 'Study progress', clear: 'Clear them on your progress page (“forget”), or clear Cueory’s site data in your browser.' },
  { id: 'games', title: 'Game results and settings', clear: 'Clear results with “forget” on Daily Games, or clear Cueory’s site data in your browser.' },
  { id: 'reminders', title: 'Display, reminders and pop-ups', clear: 'Choose “Follow device” in the footer’s theme switch, or clear Cueory’s site data in your browser.' },
  { id: 'offline', title: 'Offline copies', clear: 'Clear Cueory’s site data in your browser.' },
  { id: 'signin', title: 'Sign-in', clear: 'Signing out removes the session; clearing Cueory’s site data removes the rest.' },
];

export interface StorageKey {
  /** Which heading on /privacy lists it. */
  group: StorageGroup;
  /** The exact key. For a family of keys, the name as /privacy shows it, with a <placeholder> for the varying part. */
  name: string;
  /** For a family of keys: the fixed start every key in it shares. */
  prefix?: string;
  /** local: localStorage, stays until cleared. session: sessionStorage, this tab only. */
  storage: 'local' | 'session';
  /** What it holds, in plain words. */
  holds: string;
  /** Why the site keeps it. */
  purpose: string;
  /** What delete-my-account does with it. sign-out: signing out removes it (deletion signs out). */
  onDeletion: 'cleared' | 'sign-out';
  /**
   * Where /privacy describes it in plain words: the section heading and a phrase that must appear in that section.
   * 'accounts-closed' only for keys written after sign-in, while public accounts are closed (site.accountsOpen false).
   */
  disclosure: { section: string; phrase: string } | 'accounts-closed';
}

const STUDY = 'Studying on this device';
const GAMES = 'Playing daily games';
const SETTINGS = 'Settings and reminders';
const sharedSettings = { section: SETTINGS, phrase: 'your game settings such as sound, contrast, timer and motion' };

export const storageKeys: readonly StorageKey[] = Object.freeze([
  { group: 'study', name: PROGRESS_STORAGE_KEY, storage: 'local', holds: 'setup answers, card piles and stars', purpose: 'keep study progress on this device', onDeletion: 'cleared', disclosure: { section: STUDY, phrase: 'If you enter your course or exam date, star a card' } },
  { group: 'study', name: legacyStarsKey('<deck>'), prefix: legacyStarsKey(''), storage: 'local', holds: 'older per-deck stars', purpose: 'keep stars saved before they moved into the progress record', onDeletion: 'cleared', disclosure: { section: STUDY, phrase: 'star a card' } },
  { group: 'study', name: RESUME_STORAGE_KEY, storage: 'local', holds: 'the activity, page and question you were on, with your answers so far', purpose: 'let you pick up where you stopped', onDeletion: 'cleared', disclosure: { section: STUDY, phrase: 'That saved place expires after 14 days.' } },
  { group: 'study', name: ROUNDING_STORAGE_KEY, storage: 'local', holds: 'how you chose to round answers on the nursing math practice boards (a setting for each kind of answer)', purpose: 'remember your rounding choices', onDeletion: 'cleared', disclosure: { section: SETTINGS, phrase: 'The nursing math practice boards can remember how you chose to round answers on this device.' } },
  { group: 'study', name: ANATOMY_BOOKMARKS_STORAGE_KEY, storage: 'local', holds: 'the anatomy lab parts you bookmarked (body system and part id)', purpose: 'let you study only your bookmarked parts', onDeletion: 'cleared', disclosure: { section: STUDY, phrase: 'If you bookmark parts in the anatomy lab, the browser saves which ones' } },
  { group: 'study', name: ADAPTIVE_STORAGE_KEY, storage: 'local', holds: 'which practice questions you got right or wrong, and the day, and each lesson’s latest unit pre-test counts (asked and right)', purpose: 'suggest what to study next and mark what a pre-test showed you can skip', onDeletion: 'cleared', disclosure: { section: STUDY, phrase: 'the browser saves which practice questions you got right or wrong' } },
  { group: 'reminders', name: PROMO_STORAGE_KEY, storage: 'local', holds: 'a date left by the retired launch-list panel', purpose: 'nothing now; older versions used it to keep the panel away', onDeletion: 'cleared', disclosure: { section: SETTINGS, phrase: 'Older versions of Cueory showed a launch-list panel' } },
  { group: 'reminders', name: SIGNUP_POPUP_STORAGE_KEY, storage: 'local', holds: 'when the launch-updates pop-up was last shown or closed', purpose: 'show the pop-up at most once every 3 hours', onDeletion: 'cleared', disclosure: { section: SETTINGS, phrase: 'a signup pop-up about the email list may appear after 10 seconds of viewing' } },
  { group: 'reminders', name: THEME_STORAGE_KEY, storage: 'local', holds: 'Light or Dark, when you pick one', purpose: 'remember your theme pick', onDeletion: 'cleared', disclosure: { section: SETTINGS, phrase: 'whether you chose the light or dark theme' } },
  { group: 'games', name: STATS_STORAGE_KEY, storage: 'local', holds: 'daily game results, when stats are on', purpose: 'show game stats and streaks', onDeletion: 'cleared', disclosure: { section: GAMES, phrase: 'it automatically saves finished games on this device' } },
  { group: 'games', name: SUDOKU_STATS_STORAGE_KEY, storage: 'local', holds: 'sudoku solve days, levels and times, when stats are on', purpose: 'show sudoku stats per level', onDeletion: 'cleared', disclosure: { section: GAMES, phrase: 'the level, date and time taken for your first solve of each level each day' } },
  { group: 'games', name: TACHYYY_STORAGE_KEY, storage: 'local', holds: 'tachyyy mode on or off, and the seconds you chose per question', purpose: 'remember your countdown choice', onDeletion: 'cleared', disclosure: { section: SETTINGS, phrase: 'your tachyyy mode choice' } },
  { group: 'games', name: PICCLINE_SAVE_KEY, storage: 'local', holds: "today's word path board: answers and other words found, cues used and wrong tries", purpose: 'bring the board back after a reload and keep a finished board finished that day', onDeletion: 'cleared', disclosure: { section: GAMES, phrase: 'piccline also saves the board you are playing today on this device' } },
  { group: 'games', name: VIALO_SAVE_KEY, storage: 'local', holds: "today's word-guessing game: the words you tried", purpose: 'bring the board back after a reload and keep a finished game finished that day', onDeletion: 'cleared', disclosure: { section: GAMES, phrase: 'also save the board you are playing today on this device' } },
  { group: 'games', name: SUDOKU_SAVE_KEY, storage: 'local', holds: "today's sudoku boards, one per level: numbers, cues, marks, time and error count", purpose: 'bring the board back after a reload and keep a finished board finished that day', onDeletion: 'cleared', disclosure: { section: GAMES, phrase: 'also save the board you are playing today on this device' } },
  { group: 'games', name: CROSSWORD_SAVE_KEY, storage: 'local', holds: "today's crossword boards, one per size: letters, revealed or checked squares, help used and time", purpose: 'bring the board back after a reload and keep a finished board finished that day', onDeletion: 'cleared', disclosure: { section: GAMES, phrase: 'also save the board you are playing today on this device' } },
  { group: 'games', name: CROSSWORD_SETTINGS_KEY, storage: 'local', holds: 'crossword settings', purpose: 'remember crossword settings', onDeletion: 'cleared', disclosure: sharedSettings },
  { group: 'games', name: SUDOKU_SETTINGS_KEY, storage: 'local', holds: 'sudoku settings', purpose: 'remember sudoku settings', onDeletion: 'cleared', disclosure: sharedSettings },
  { group: 'games', name: GAME_SETTINGS_STORAGE_KEY, storage: 'local', holds: 'high contrast, reduced motion and game sounds', purpose: 'remember the shared game settings', onDeletion: 'cleared', disclosure: sharedSettings },
  { group: 'games', name: VIALO_HARD_MODE_STORAGE_KEY, storage: 'local', holds: 'hard mode setting for today', purpose: 'remember hard mode choice after the first guess of the day', onDeletion: 'cleared', disclosure: sharedSettings },
  { group: 'games', name: PILLO_HARD_MODE_STORAGE_KEY, storage: 'local', holds: 'legacy hard mode setting for today', purpose: 'migrate legacy hard mode setting', onDeletion: 'cleared', disclosure: sharedSettings },
  { group: 'games', name: GAME_HELP_STORAGE_KEY, storage: 'local', holds: "which daily games' rules you've seen (game names only)", purpose: "stop showing a game's first-visit rules once you've seen them", onDeletion: 'cleared', disclosure: { section: SETTINGS, phrase: 'which games’ instructions you have seen' } },
  { group: 'reminders', name: HOME_TIP_STORAGE_KEY, storage: 'local', holds: 'up to three days you finished a puzzle, and whether you dismissed the tip', purpose: 'decide when to suggest adding cueory to the home screen', onDeletion: 'cleared', disclosure: { section: SETTINGS, phrase: 'up to three dates on which you finished a puzzle' } },
  { group: 'reminders', name: LAST_WELCOME_STORAGE_KEY, storage: 'local', holds: 'the previous welcome note', purpose: 'show a different one next visit', onDeletion: 'cleared', disclosure: { section: SETTINGS, phrase: 'the last welcome note on this device' } },
  { group: 'reminders', name: NOTE_SOUND_STORAGE_KEY, storage: 'local', holds: 'whether glove-note sounds are on', purpose: 'remember the glove-note sound choice', onDeletion: 'cleared', disclosure: { section: SETTINGS, phrase: 'your note-sound choice' } },
  ...SURVEY_STORAGE_KEYS.map((name) => ({ group: 'reminders' as const, name, storage: 'local' as const, holds: 'that you closed the survey prompt', purpose: 'keep the prompt closed', onDeletion: 'cleared' as const, disclosure: { section: SETTINGS, phrase: 'A survey prompt can remember that you dismissed it.' } })),
  { group: 'signin', name: `${GUEST_IMPORT_MARKER_PREFIX}<id>`, prefix: GUEST_IMPORT_MARKER_PREFIX, storage: 'local', holds: "that this browser's progress was imported into an account, or that you said no", purpose: 'ask only once per account', onDeletion: 'cleared', disclosure: 'accounts-closed' },
  { group: 'signin', name: AUTH_STORAGE_KEY, storage: 'local', holds: 'your sign-in session', purpose: 'keep you signed in', onDeletion: 'sign-out', disclosure: 'accounts-closed' },
  { group: 'signin', name: PKCE_VERIFIER_STORAGE_KEY, storage: 'local', holds: 'a one-time sign-in check', purpose: 'finish a sign-in safely', onDeletion: 'cleared', disclosure: 'accounts-closed' },
  { group: 'signin', name: PKCE_FLOW_LIST_STORAGE_KEY, storage: 'local', holds: 'the list of sign-ins in progress', purpose: 'finish a sign-in safely', onDeletion: 'cleared', disclosure: 'accounts-closed' },
  { group: 'signin', name: pkceFlowStorageKey('<id>'), prefix: `${AUTH_STORAGE_KEY}-flow-`, storage: 'local', holds: 'a one-time sign-in check for one sign-in', purpose: 'finish a sign-in safely', onDeletion: 'cleared', disclosure: 'accounts-closed' },
  { group: 'reminders', name: VISIT_STORAGE_KEY, storage: 'session', holds: 'which glove notes appeared during this visit, when the visit started, when the last message glove appeared and which gloves were used', purpose: 'show a message glove every 30 minutes without repeating one', onDeletion: 'cleared', disclosure: { section: SETTINGS, phrase: 'glove notes remember which notes appeared in this tab' } },
  { group: 'reminders', name: BREAK_STORAGE_KEY, storage: 'session', holds: "your break timer's state, for up to two hours", purpose: 'keep the timer through a reload', onDeletion: 'cleared', disclosure: { section: SETTINGS, phrase: 'The break timer can remember its state in this tab for up to two hours.' } },
  { group: 'study', name: CALC_POS_KEY, storage: 'session', holds: 'where you moved the practice calculator on the screen', purpose: 'keep the calculator where you put it during this visit', onDeletion: 'cleared', disclosure: { section: SETTINGS, phrase: 'The practice calculator can remember where you moved it and whether its keys are hidden in this tab.' } },
  { group: 'study', name: CALC_KEYS_KEY, storage: 'session', holds: 'whether you hid the practice calculator keys', purpose: 'keep the keys hidden or shown during this visit', onDeletion: 'cleared', disclosure: { section: SETTINGS, phrase: 'The practice calculator can remember where you moved it and whether its keys are hidden in this tab.' } },
] satisfies StorageKey[]);

/** localStorage keys with a fixed name that deletion clears. */
export function fixedLocalKeysToClear(keys: readonly StorageKey[] = storageKeys): string[] {
  return keys.filter((key) => key.storage === 'local' && key.onDeletion === 'cleared' && !key.prefix).map((key) => key.name);
}

/** The fixed starts of localStorage key families that deletion clears. */
export function localPrefixesToClear(keys: readonly StorageKey[] = storageKeys): string[] {
  return keys.filter((key) => key.storage === 'local' && key.onDeletion === 'cleared' && key.prefix).map((key) => key.prefix!);
}

/** sessionStorage keys deletion clears in this tab. */
export function sessionKeysToClear(keys: readonly StorageKey[] = storageKeys): string[] {
  return keys.filter((key) => key.storage === 'session' && key.onDeletion === 'cleared').map((key) => key.name);
}

