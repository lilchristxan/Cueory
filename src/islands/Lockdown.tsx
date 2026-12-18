import { useCallback, useEffect, useReducer, useRef } from 'react';
import '../styles/lockdown.css';
import { fullscreenAvailable, toggleFullscreen, fullscreenActive } from '../scripts/fullscreen';
import { blockCopying, exitsLine, LOCKDOWN_START, lockdownReduce, watchLeaving, type LockdownState } from '../scripts/lockdown';

/** Lockdown for one sitting: the state, the lock button's handler and the return handler. Nothing is stored. */
export function useLockdown(watching = true) {
  const [state, dispatch] = useReducer(lockdownReduce, LOCKDOWN_START);
  useEffect(() => {
    if (!state.on) return;
    document.documentElement.setAttribute('data-lockdown', '');
    const stopBlocking = blockCopying();
    const stopWatching = watching ? watchLeaving(() => dispatch('left')) : () => {};
    return () => {
      document.documentElement.removeAttribute('data-lockdown');
      stopBlocking();
      stopWatching();
    };
  }, [state.on, watching]);
  const toggle = useCallback(async () => {
    if (state.on) {
      dispatch('off');
      if (fullscreenActive()) await toggleFullscreen();
      return;
    }
    // Full screen first: it needs this tap, and a refusal still leaves Lockdown on (tab and focus checks still work).
    if (fullscreenAvailable() && !fullscreenActive()) await toggleFullscreen();
    dispatch('on');
  }, [state.on]);
  const back = useCallback(async () => {
    if (fullscreenAvailable() && !fullscreenActive()) await toggleFullscreen();
    dispatch('return');
  }, []);
  const restart = useCallback(() => dispatch('restart'), []);
  return { state, toggle, back, restart };
}

/** The opt-in lock icon button. Its name is "Lockdown"; aria-pressed says whether it is on. */
export function LockdownButton({ state, onToggle, className }: { state: LockdownState; onToggle: () => void; className?: string }) {
  return (
    <button type="button" className={className} aria-label="Lockdown" aria-pressed={state.on} data-testid="lockdown-toggle" onClick={onToggle}>
      <svg aria-hidden="true" focusable="false" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <rect x="5" y="11" width="14" height="9" rx="2" />
        <path d={state.on ? 'M8 11V8a4 4 0 0 1 8 0v3' : 'M8 11V8a4 4 0 0 1 7.5-2'} />
      </svg>
    </button>
  );
}

/** Covers the test while the student is away. The Return button puts them back in full screen. */
export function LockdownOverlay({ state, onReturn }: { state: LockdownState; onReturn: () => void }) {
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => { if (state.away) button.current?.focus(); }, [state.away]);
  if (!state.away) return null;
  return (
    <div role="dialog" aria-modal="true" aria-label="Return to the test" data-testid="lockdown-overlay" className="fixed inset-0 z-50 flex items-center justify-center bg-page p-6">
      <button
        ref={button}
        type="button"
        data-testid="lockdown-return"
        onClick={onReturn}
        className="press inline-flex min-h-(--tap-min) min-w-(--tap-min) items-center justify-center rounded-pill bg-button px-6 py-3 text-on-button hover:bg-button-hover focus-visible:outline-2 focus-visible:outline-offset-2"
      >
        Return to the test
      </button>
    </div>
  );
}

/** The results line: "Left the test N times", shown only when Lockdown was used. */
export function LockdownExits({ state }: { state: LockdownState }) {
  const line = exitsLine(state);
  return line ? <p className="text-sm text-ink-soft" data-testid="lockdown-exits">{line}</p> : null;
}
