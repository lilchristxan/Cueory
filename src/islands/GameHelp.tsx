import '../styles/gamesettings.css';
import '../styles/gamehelp.css';
import { lazy, Suspense, useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { browserStorage } from '../scripts/storage';
import type { GameHelpContent } from './gamehelpcontent';
import { helpSeen, markHelpSeen, TOPIC_GAME, type HelpTopic } from './gamehelpseen';

/**
 * How to play, for every daily game (issue #736; text in gamehelpcontent.ts, seen helpers in gamehelpseen.ts).
 *
 *   const help = useGameHelp('triage');
 *   <GameHelpButton help={help} name="sudoku" className="sudoku-icon-button" />  // the "?" and its dialog
 *
 * The dialog module (and its help prose) loads lazily on open, and preloads on pointer/focus of the "?" button.
 * The dialog traps focus, closes with Escape, the × or "got it", and gives focus back to the "?" button.
 */

const loadGameHelpDialogPanel = () => import('./GameHelpDialogPanel.tsx');
const LazyGameHelpDialogPanel = lazy(loadGameHelpDialogPanel);

/** Preloads the help dialog chunk on pointer/focus so the first open feels instant. */
export function preloadGameHelp(): void {
  void loadGameHelpDialogPanel();
}

export interface GameHelpState {
  content: GameHelpContent;
  /** Topic key for lazy lookup inside GameHelpDialogPanel. */
  topic?: HelpTopic;
  /** Kept for callers; the first-visit rules open the "?" dialog itself. */
  firstVisit: boolean;
  open: boolean;
  button: RefObject<HTMLButtonElement | null>;
  show: () => void;
  close: () => void;
  dismiss: () => void;
}

export function useGameHelp(topic: HelpTopic): GameHelpState {
  const game = TOPIC_GAME[topic];
  const [firstVisit, setFirstVisit] = useState(false);
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  // First visit to this game on this device (docs/GAMES-PARITY.md, D-177): open the same "?" dialog once. The saved
  // "seen" mark is read here, after hydration, so the first client render matches the server HTML.
  useEffect(() => {
    const storage = browserStorage();
    if (!storage || helpSeen(storage, game)) return;
    markHelpSeen(storage, game);
    // Blocked storage can't remember the mark: don't open a dialog over the game on every load.
    if (!helpSeen(storage, game)) return;
    setFirstVisit(true);
    setOpen(true);
  }, [game]);
  const seen = () => {
    markHelpSeen(browserStorage(), game);
    setFirstVisit(false);
  };
  return {
    content: { game, play: [], settingsIntro: '', settings: [] },
    topic,
    firstVisit,
    open,
    button,
    show: () => { seen(); setOpen(true); },
    close: () => setOpen(false),
    // The card goes away, so focus moves to the "?" that brings the rules back.
    dismiss: () => { seen(); button.current?.focus(); },
  };
}

export function GameHelpDialog({ help, name, extra }: { help: GameHelpState; name: string; extra?: ReactNode }) {
  if (!help.open) return null;
  return (
    <Suspense fallback={null}>
      <LazyGameHelpDialogPanel help={help} name={name} extra={extra} />
    </Suspense>
  );
}

/** The "?" corner button and its dialog. Each game passes its own corner-button class so it matches its other buttons. */
/** `extra` is game-specific help shown above the steps, such as pillo's legend of marks. */
export function GameHelpButton({ help, name, className, extra }: { help: GameHelpState; name: string; className: string; extra?: ReactNode }) {
  return <>
    <button
      ref={help.button}
      type="button"
      className={className}
      aria-label={`how to play ${name}`}
      aria-haspopup="dialog"
      data-testid="game-help-button"
      onPointerEnter={preloadGameHelp}
      onPointerDown={preloadGameHelp}
      onFocus={preloadGameHelp}
      onClick={help.show}
    >
      <span aria-hidden="true">?</span>
    </button>
    <GameHelpDialog help={help} name={name} extra={extra} />
  </>;
}
