import '../styles/gamesettings.css';
import '../styles/gamehelp.css';
import { useEffect, useId, useRef, type ReactNode } from 'react';
import { dailyGames } from '../config/games';
import { GAME_HELP, SHARED_SETTINGS_NOTE, type GameHelpContent } from './gamehelpcontent';
import { trappedFocusIndex } from './gamesettings';
import type { GameHelpState } from './GameHelp';

const FOCUSABLE = 'button:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])';

/** The game's one-line description (src/config/games.ts), shown at the top of its help. */
function gameLine(content: GameHelpContent): string | undefined {
  return (content.game === 'pulse' ? dailyGames[0] : dailyGames.find((game) => game.id === content.game))?.line;
}

function PlaySteps({ content }: { content: GameHelpContent }) {
  return <ol className="game-help-steps">{content.play.map((step) => <li key={step}>{step}</li>)}</ol>;
}

/**
 * Modal dialog body for GameHelp, dynamically imported only when opened or preloaded
 * on pointer/focus of the "?" button. Keeps identical focus trap, Escape, and return-focus behavior.
 */
export default function GameHelpDialogPanel({ help, name, extra }: { help: GameHelpState; name: string; extra?: ReactNode }) {
  const overlay = useRef<HTMLDialogElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const id = useId();
  const close = useRef(help.close);
  close.current = help.close;
  const { button } = help;
  const content = help.topic ? GAME_HELP[help.topic] : help.content;

  useEffect(() => {
    // A modal <dialog> sits in the top layer, so the page behind it is inert.
    if (overlay.current && !overlay.current.open) overlay.current.showModal?.();
    // Only buttons here, no radio groups, so every focusable control is its own Tab stop.
    const stops = () => [...(panel.current?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? [])];
    stops()[0]?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { event.preventDefault(); close.current(); return; }
      if (event.key !== 'Tab') return;
      const list = stops();
      const target = trappedFocusIndex(list.length, list.indexOf(document.activeElement as HTMLElement), event.shiftKey);
      if (target === undefined) return;
      event.preventDefault();
      list[target]?.focus();
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      button.current?.focus();
    };
  }, [button]);

  return <dialog
    ref={overlay}
    className="game-settings-overlay game-help-overlay"
    aria-labelledby={`${id}-title`}
    data-testid="game-help"
    onCancel={(event) => { event.preventDefault(); help.close(); }}
    onPointerDown={(event) => { if (event.target === event.currentTarget) help.close(); }}
  >
    {/* The header row stays put and only the body scrolls, so the × never sits on top of any text (Christian's iPhone test). */}
    <div ref={panel} className="game-help">
      {/* Title centred at the top (Christian's brief): an empty 44 px slot on the left balances the × on the right. */}
      <div className="game-help-header">
        <span className="game-help-balance" aria-hidden="true" />
        <h2 id={`${id}-title`} className="game-help-title">how to play {name}</h2>
        <button type="button" className="game-settings-close" aria-label="close how to play" onClick={help.close}><span aria-hidden="true">×</span></button>
      </div>
      <div className="game-help-body" data-testid="game-help-body">
      {gameLine(content) && <p className="game-help-line">{gameLine(content)}</p>}
      {extra}
      <PlaySteps content={content} />
      <h3 className="game-help-subheading">settings</h3>
      <p className="game-help-note">{content.settingsIntro}</p>
      {content.settings.length > 0 && <dl className="game-help-settings">
        {content.settings.map(({ name: setting, detail }) => <div key={setting}><dt>{setting}</dt><dd>{detail}</dd></div>)}
      </dl>}
      <p className="game-help-note">{SHARED_SETTINGS_NOTE}</p>
      <div className="game-help-actions"><button type="button" className="game-help-action" onClick={help.close}>got it</button></div>
      </div>
    </div>
  </dialog>;
}
