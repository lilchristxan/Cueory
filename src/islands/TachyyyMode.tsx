import { useEffect, useId, useRef, useState } from 'react';
import { browserStorage } from '../scripts/theme';
import {
  barLeft, clock, inWords, MAX_SECONDS, MIN_SECONDS, parseSettings, remainingInWords, resumedDeadline, secondsLeft, serializeSettings, stepSeconds, STORAGE_KEY,
  type TachyyySettings,
} from './tachyyymode';

interface Props {
  /** Changes with every new question, so the countdown starts again. */
  questionKey: string;
  /** True while the student is still guessing this question. */
  guessing: boolean;
  /** Called once when the time runs out: mark the question not right and move on. */
  onTimeUp: () => void;
  /** The tachyyy tile (the game's own artwork), passed in so this island stays free of image imports. */
  icon: string;
  /** The tachyyy name as its own artwork, for Light and for Evening (never typed in a font). */
  wordmark?: string;
  wordmarkEvening?: string;
}

const round = 'press inline-flex size-(--tap-min) shrink-0 items-center justify-center rounded-pill border border-control text-ink';

/**
 * The tachyyy mode chip, its settings and the bar that runs down. The countdown pauses while the settings are open.
 * The time left is shown as text as well as a bar, so the bar is never the only signal.
 */
export default function TachyyyMode({
  questionKey, guessing, onTimeUp, icon,
  wordmark = '/brand/games/tachyyy-wordmark-light.svg', wordmarkEvening = '/brand/games/tachyyy-wordmark-dark.svg',
}: Props) {
  const [settings, setSettings] = useState<TachyyySettings>(() => parseSettings(null));
  const [open, setOpen] = useState(false);
  const [explain, setExplain] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  // The deadline remembers which question it belongs to, so a new question never inherits the last one's spent time.
  const [timer, setTimer] = useState({ key: '', deadline: 0 });
  const fired = useRef(false);
  const pausedAt = useRef<number | null>(null);
  const bar = useRef<HTMLDivElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const chip = useRef<HTMLButtonElement>(null);
  const less = useRef<HTMLButtonElement>(null);
  const more = useRef<HTMLButtonElement>(null);
  const timeUp = useRef(onTimeUp);
  timeUp.current = onTimeUp;
  const panelId = useId();
  const explainId = useId();
  const running = settings.on && guessing && !open;
  const timerKey = `${questionKey}|${settings.seconds}|${settings.on}`;
  const current = timer.key === timerKey;

  // The saved choice is read after the first paint, so the server-free first render matches (client:only islands too).
  useEffect(() => {
    try {
      setSettings(parseSettings(browserStorage()?.getItem(STORAGE_KEY)));
    } catch {
      /* private mode: stay with the defaults */
    }
  }, []);

  // A button that reaches its limit turns off; focus moves to the other one first, so it never falls to the page.
  const step = (direction: 1 | -1) => {
    const seconds = stepSeconds(settings.seconds, direction);
    if (seconds <= MIN_SECONDS) more.current?.focus();
    else if (seconds >= MAX_SECONDS) less.current?.focus();
    save({ ...settings, seconds });
  };

  const save = (next: TachyyySettings) => {
    setSettings(next);
    try {
      browserStorage()?.setItem(STORAGE_KEY, serializeSettings(next));
    } catch {
      /* nothing kept; the mode still works for this visit */
    }
  };

  // A new question, a new time, or turning the mode on: a fresh, full countdown.
  useEffect(() => {
    fired.current = false;
    const start = Date.now();
    // A new deadline made while the settings are open is full length from now, so the pause is counted from now too.
    if (pausedAt.current !== null) pausedAt.current = start;
    setNow(start);
    setTimer({ key: timerKey, deadline: start + settings.seconds * 1000 });
  }, [timerKey, settings.seconds]);

  // While the settings are open the countdown waits: on closing, the deadline moves by the time spent there.
  useEffect(() => {
    if (open) pausedAt.current = Date.now();
    else if (pausedAt.current !== null) {
      const from = pausedAt.current;
      const resumed = Date.now();
      pausedAt.current = null;
      setTimer((t) => ({ ...t, deadline: resumedDeadline(t.deadline, from, resumed) }));
      setNow(resumed);
    }
  }, [open]);

  // No "done" button: a click or tap anywhere else on the page closes the panel, and so does Escape (focus goes back to
  // the chip, so a keyboard user is not left on a control that has gone).
  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => {
      if (event.target instanceof Node && !root.current?.contains(event.target)) setOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      setOpen(false);
      chip.current?.focus();
    };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', escape);
    };
  }, [open]);

  useEffect(() => {
    if (!running) return;
    const timer = window.setInterval(() => setNow(Date.now()), 200);
    return () => window.clearInterval(timer);
  }, [running]);

  useEffect(() => {
    if (!running || fired.current || timer.key !== timerKey || now < timer.deadline) return;
    fired.current = true;
    timeUp.current();
  }, [running, now, timer, timerKey]);

  // The bar's length is a custom property set on the element itself (the .progress-fill pattern), never a style attribute.
  useEffect(() => {
    bar.current?.style.setProperty('--progress', String(settings.on && guessing ? (current ? barLeft(timer.deadline, now, settings.seconds) : 1) : 0));
  });

  const left = current ? secondsLeft(timer.deadline, now) : settings.seconds;
  // "tachyyy mode" with the name as the game's own wordmark; the site's .logo rule shows the Light or Evening file.
  const name = (
    <span className="inline-flex items-center gap-1.5">
      <span className="logo w-16 shrink-0" data-testid="tachyyy-wordmark">
        <img className="logo-day" src={wordmark} alt="tachyyy" width="5729" height="2100" loading="lazy" decoding="async" />
        <img className="logo-evening" src={wordmarkEvening} alt="tachyyy" width="5729" height="2100" loading="lazy" decoding="async" />
      </span>
      <span>mode</span>
    </span>
  );
  return (
    <div ref={root} className="relative" data-testid="tachyyy-mode">
      <div className="flex justify-end">
        <button
          ref={chip}
          type="button"
          aria-expanded={open}
          aria-controls={panelId}
          onClick={() => setOpen((value) => !value)}
          data-testid="tachyyy-chip"
          className={`chip-tip-host press relative inline-flex min-h-(--tap-min) min-w-(--tap-min) items-center justify-center gap-2 rounded-pill border border-control py-1 ps-1.5 text-sm font-bold text-ink ${settings.on ? 'pe-3' : 'pe-1.5'}`}
        >
          <img src={icon} alt="" width="32" height="32" loading="lazy" decoding="async" className="size-8 rounded-pill" />
          {/* The name is always there for screen readers; sighted visitors see it as a tip under the cursor or on keyboard focus
              (.chip-tip in global.css). A touch screen reads the name from the panel the tap opens. */}
          <span className="sr-only">tachyyy mode{settings.on ? '' : ', off'}</span>
          <span
            aria-hidden="true"
            data-testid="tachyyy-tip"
            className="chip-tip"
          >
            {name}
          </span>
          {settings.on && (
            <span className="rounded-pill bg-button px-2 py-0.5 text-on-button" data-testid="tachyyy-clock">
              <span aria-hidden="true">{guessing ? clock(left) : clock(settings.seconds)}</span>
              <span className="sr-only">on, {inWords(settings.seconds)} for each question</span>
            </span>
          )}
        </button>
      </div>
      {settings.on && (
        // The time left, for screen readers: a timer is not announced as it changes, so it is read when someone looks.
        <p role="timer" className="sr-only" data-testid="tachyyy-remaining">
          {guessing ? remainingInWords(left) : `${inWords(settings.seconds)} for each question`}
        </p>
      )}
      {settings.on && (
        <div className="progress-track mt-2 h-1.5" aria-hidden="true">
          <div ref={bar} className="progress-fill" data-testid="tachyyy-bar" />
        </div>
      )}
      {open && (
        <div id={panelId} role="group" aria-label="tachyyy mode" data-testid="tachyyy-panel" className="absolute end-0 top-full z-10 mt-2 w-72 max-w-full rounded-xl border border-line bg-page p-4 shadow-card">
          <div className="flex items-center justify-between gap-3">
            <label className="flex min-h-(--tap-min) items-center gap-3">
              <input type="checkbox" role="switch" checked={settings.on} onChange={(e) => save({ ...settings, on: e.currentTarget.checked })} className="size-6 accent-(--color-button)" aria-label="tachyyy mode" />
              {name}
            </label>
            <button type="button" className={round} aria-label="what tachyyy mode does" aria-expanded={explain} aria-controls={explainId} onClick={() => setExplain((value) => !value)} data-testid="tachyyy-explain">
              <span aria-hidden="true">?</span>
            </button>
          </div>
          <div className="mt-2 flex items-center justify-between gap-2">
            <button ref={less} type="button" className={round} aria-label="less time" disabled={settings.seconds <= MIN_SECONDS} onClick={() => step(-1)}>
              <span aria-hidden="true">−</span>
            </button>
            <p className="text-lg font-bold" aria-live="polite">
              <span aria-hidden="true" data-testid="tachyyy-seconds">{settings.seconds}s</span>
              <span className="sr-only">{inWords(settings.seconds)}</span>
            </p>
            <button ref={more} type="button" className={round} aria-label="more time" disabled={settings.seconds >= MAX_SECONDS} onClick={() => step(1)}>
              <span aria-hidden="true">+</span>
            </button>
          </div>
          <p id={explainId} hidden={!explain} className="mt-2 text-sm text-ink-soft" data-testid="tachyyy-explanation">
            when the time runs out, the question is marked not right and the next one comes up. the countdown waits while this panel is open.
          </p>
        </div>
      )}
    </div>
  );
}
