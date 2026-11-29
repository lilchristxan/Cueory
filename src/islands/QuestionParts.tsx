import { useEffect, useRef, useState, type ReactNode, type Ref } from 'react';
import FlagMount from './FlagMount';
import { canSpeak } from './anatomyspeech';
import { choiceKey, crossShortcut, isTypingTarget, type ChoiceKey } from './crossout';
import { createReadAloud, watchLocalVoice, NO_LOCAL_VOICE_MESSAGE, type ReadAloud } from './readaloud';

/**
 * The shared pieces of every question box: icon buttons, the bottom row (primary action, read-aloud, flag), the
 * cross-out button and the 1 to 9 keys. Each icon button has an aria-label and a title and is at least 44 px square.
 */
const tap = 'press inline-flex size-(--tap-min) shrink-0 items-center justify-center rounded-pill focus-visible:outline-2 focus-visible:outline-offset-2';
export const iconPlain = `${tap} border border-control text-ink hover:bg-surface`;
export const iconPrimary = `${tap} bg-button text-on-button hover:bg-button-hover disabled:opacity-50`;

type IconName = 'hint' | 'check' | 'next' | 'eye' | 'speaker' | 'stop' | 'cross' | 'thumb-up' | 'thumb-down' | 'retry';

const paths: Record<IconName, ReactNode> = {
  hint: <><path d="M9 18h6M10 21h4" /><path d="M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0 0 12 3Z" /></>,
  check: <path d="M4 12.5 9.5 18 20 6" />,
  next: <path d="M5 12h14M13 6l6 6-6 6" />,
  eye: <><path d="M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12Z" /><circle cx="12" cy="12" r="2.8" /></>,
  speaker: <><path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4Z" /><path d="M15.5 9a4.2 4.2 0 0 1 0 6M18 6.5a8 8 0 0 1 0 11" /></>,
  stop: <rect x="7" y="7" width="10" height="10" rx="1.5" />,
  cross: <><circle cx="12" cy="12" r="8.5" /><path d="M7 17 17 7" /></>,
  'thumb-up': <path d="M4 11h3.5v8H4zM7.5 11 11 4.5c1.4 0 2.2 1 2 2.3L12.6 10H18a2 2 0 0 1 2 2.4l-1 5a2 2 0 0 1-2 1.6H7.5" />,
  'thumb-down': <path d="M4 5h3.5v8H4zM7.5 13 11 19.5c1.4 0 2.2-1 2-2.3L12.6 14H18a2 2 0 0 0 2-2.4l-1-5a2 2 0 0 0-2-1.6H7.5" />,
  retry: <path d="M20 12a8 8 0 1 1-2.6-5.9M20 4v5h-5" />,
};

export function Icon({ name }: { name: IconName }) {
  return (
    <svg viewBox="0 0 24 24" className="size-6" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      {paths[name]}
    </svg>
  );
}

interface IconButtonProps {
  icon: IconName;
  label: string;
  onClick?: () => void;
  primary?: boolean;
  disabled?: boolean;
  ariaDisabled?: boolean;
  pressed?: boolean;
  testId?: string;
  buttonRef?: Ref<HTMLButtonElement>;
}

/** An icon-only button: the label is its accessible name and its tooltip. */
export function IconButton({ icon, label, onClick, primary = false, disabled, ariaDisabled, pressed, testId, buttonRef }: IconButtonProps) {
  const common = { 'aria-label': label, 'aria-pressed': pressed, 'aria-disabled': ariaDisabled || undefined, 'data-testid': testId, disabled };
  return (
    <button ref={buttonRef} type="button" onClick={onClick} className={primary ? iconPrimary : iconPlain} {...common}>
      <Icon name={icon} />
    </button>
  );
}

/** Reads `text` aloud. Shows a pulsing ring and a stop icon while playing; a second tap stops. Hidden where the browser cannot speak. */
export function ReadAloudButton({ text }: { text: string }) {
  const player = useRef<ReadAloud | null>(null);
  const [playing, setPlaying] = useState(false);
  const [able, setAble] = useState(false);
  const [voiceOk, setVoiceOk] = useState(false);
  useEffect(() => {
    setAble(canSpeak());
    const stopWatching = watchLocalVoice(setVoiceOk);
    const made = createReadAloud();
    player.current = made;
    const off = made.subscribe(setPlaying);
    return () => { off(); made.stop(); player.current = null; stopWatching(); };
  }, []);
  // A different question stops the old one being read.
  useEffect(() => () => { player.current?.stop(); }, [text]);
  if (!able) return null;
  if (!voiceOk) {
    return <p className="text-sm text-ink-soft" data-testid="read-aloud-unavailable">{NO_LOCAL_VOICE_MESSAGE}</p>;
  }
  const label = playing ? 'stop reading' : 'read aloud';
  return (
    <button type="button" aria-pressed={playing} aria-label={label} data-testid="read-aloud"
      onClick={() => player.current?.toggle(text)} className={`read-aloud ${iconPlain}`}>
      <Icon name={playing ? 'stop' : 'speaker'} />
    </button>
  );
}

/**
 * The question box's bottom row, inside the box: the primary actions first (so Tab reaches them straight after the
 * question), then read-aloud, then flag. The flag's panel opens above the row, against the row's own edge.
 */
export function QuestionActions({ speech, page, children }: { speech: string; page?: string; children?: ReactNode }) {
  return (
    <div className="relative mt-stack flex flex-wrap items-center gap-2 border-t border-line pt-4 [&_[data-testid=flag-form]]:static" role="group" aria-label="question actions" data-testid="question-actions">
      {children}
      {speech.trim() !== '' && <ReadAloudButton text={speech} />}
      <FlagMount page={page ?? (typeof window === 'undefined' ? '/' : window.location.pathname)} variant="icon" opens="down" />
    </div>
  );
}

/** The cross-out button beside one option. */
export function CrossOutButton({ index, crossed, onToggle, disabled }: {
  index: number; crossed: boolean; onToggle: () => void; disabled?: boolean;
}) {
  const label = `${crossed ? 'bring back' : 'cross out'} choice ${index + 1}`;
  return (
    <button type="button" onClick={onToggle} disabled={disabled} aria-pressed={crossed} aria-label={label}
      aria-keyshortcuts={crossShortcut(index)} data-testid="cross-out" className={iconPlain}>
      <Icon name="cross" />
    </button>
  );
}

/** Listens for 1 to 9 (pick) and Shift+1 to 9 (cross out) while `active` and focus is inside the question box, except while typing or in the flag form. */
export function useChoiceShortcuts(optionCount: number, active: boolean, onKey: (key: ChoiceKey) => void) {
  const handler = useRef(onKey);
  handler.current = onKey;
  const count = optionCount;
  useEffect(() => {
    if (!active) return;
    const listen = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      // WCAG 2.1.4: single-key shortcuts act only while focus is inside the question box (.qb-content). Focus on the
      // board's toolbar, the page, or anything outside the box never picks or crosses out an answer.
      if (!target?.closest?.('.qb-content')) return;
      if (isTypingTarget(target) || target.closest('[data-testid="flag-form"]')) return;
      const found = choiceKey(event, count);
      if (!found) return;
      event.preventDefault();
      handler.current(found);
    };
    document.addEventListener('keydown', listen);
    return () => document.removeEventListener('keydown', listen);
  }, [active, count]);
}
