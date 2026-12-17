/**
 * Keeps spoken read-aloud audible on iOS when the ring/silent switch is on silent. While speech plays it does both of:
 * sets navigator.audioSession.type to 'playback' (W3C Audio Session API, shipped in Safari 16.4; restored afterwards), and
 * plays a silent looping clip from our own site. Nothing documents which of the two makes speechSynthesis ignore the switch
 * (the clip is an empirical workaround), so both are used, each guarded on its own. `claim()` must run synchronously
 * inside the tap handler. Failures never throw: speech goes ahead either way.
 */
export interface AudioSessionLike { type: string }
export interface SilentClip { currentTime?: number; play(): Promise<unknown> | void; pause(): void }
export interface AudioDeps {
  session?: AudioSessionLike | null;
  makeClip?: (() => SilentClip) | null;
}
export interface AudioRoute { claim(): void; release(): void }

export function createAudioRoute(deps: AudioDeps = {}): AudioRoute {
  let previousType: string | null = null;
  let clip: SilentClip | null = null;
  return {
    claim() {
      try {
        if (deps.session) {
          if (previousType === null) previousType = deps.session.type;
          deps.session.type = 'playback';
        }
      } catch { /* best effort */ }
      try {
        if (deps.makeClip) {
          clip ??= deps.makeClip();
          try { clip.currentTime = 0; } catch { /* some engines refuse before metadata loads */ }
          const started = clip.play();
          if (started && typeof (started as Promise<unknown>).catch === 'function') (started as Promise<unknown>).catch(() => {});
        }
      } catch { /* best effort */ }
    },
    release() {
      try {
        if (previousType !== null && deps.session) deps.session.type = previousType;
      } catch { /* nothing to restore */ }
      previousType = null;
      try { clip?.pause(); } catch { /* nothing to pause */ }
    },
  };
}

/** The browser's own audio session and our silent clip; both are absent (and harmless) on the server. */
export function browserAudioDeps(): AudioDeps {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return {};
  return {
    session: (navigator as { audioSession?: AudioSessionLike }).audioSession ?? null,
    makeClip: typeof Audio === 'undefined' ? null : () => { const a = new Audio('/audio/silence.mp3'); a.loop = true; a.setAttribute('playsinline', ''); return a; },
  };
}
