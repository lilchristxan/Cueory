/**
 * Read-aloud for question pages: the question and its choices are read with the device's best voice through the browser's
 * speechSynthesis. The speaker button shows a pulsing "playing" state, and a second tap stops it. The controller takes the
 * synthesis object as an argument so tests can pass a stand-in; with none (older browsers) it reports "unsupported".
 */

export interface SpeechLike {
  speak(u: unknown): void;
  cancel(): void;
  getVoices(): Array<{ name: string; lang: string; default?: boolean; localService?: boolean }>;
  /** Real browsers have these; the voice list can fill in after load (the "voiceschanged" event). */
  readonly speaking?: boolean;
  readonly pending?: boolean;
  addEventListener?(type: 'voiceschanged', listener: () => void): void;
  removeEventListener?(type: 'voiceschanged', listener: () => void): void;
}

type VoiceLike = ReturnType<SpeechLike['getVoices']>[number];

/**
 * The best voice for English: prefers a named high-quality voice (Siri, Enhanced, Premium, Natural, Google US English),
 * then a US English voice, then any English voice. Only on-device voices (`localService === true`) are ever chosen, so the
 * question text never goes to a remote speech service. Returns undefined when there is none; the caller then stays silent.
 */
export function bestVoice(voices: readonly VoiceLike[], lang = 'en'): VoiceLike | undefined {
  const english = voices.filter((v) => v.localService === true && v.lang.toLowerCase().startsWith(lang));
  const quality = /premium|enhanced|natural|siri|neural|google us english|samantha|ava|allison/i;
  return english.find((v) => quality.test(v.name) && /en[-_]us/i.test(v.lang))
    ?? english.find((v) => quality.test(v.name))
    ?? english.find((v) => /en[-_]us/i.test(v.lang))
    ?? english[0];
}

/** Turns a question and its choices into one script: "1. 1 tablet. 2. 2 tablets." with numbers spoken as list numbers. */
export function readScript(parts: { text: string; choices?: readonly string[] }): string {
  const lines = [parts.text.trim()];
  if (parts.choices?.length) parts.choices.forEach((c, i) => lines.push(`choice ${i + 1}. ${c.trim()}`));
  // Each line ends in a stop, without doubling one that is already there ("how many?" stays "how many?").
  return lines.map((l) => (/[.?!]$/.test(l) ? l : `${l}.`)).join(' ').replace(/\s+/g, ' ');
}

/** The Audio Session API (navigator.audioSession): only the part used here. */
export interface AudioSessionLike { type: string }
/** A silent looping clip, the fallback where the Audio Session API is missing. */
export interface SilentClip { play(): Promise<unknown> | void; pause(): void }
export interface AudioDeps {
  session?: AudioSessionLike | null;
  makeClip?: (() => SilentClip) | null;
}

export class ReadAloud {
  playing = false;
  /** Keeps the utterance referenced until it ends: WebKit can drop one that is garbage-collected mid-speech. */
  private current: unknown = null;
  private listeners = new Set<() => void>();
  constructor(
    private readonly synth: SpeechLike | null,
    private readonly makeUtterance: ((text: string) => { voice?: unknown; lang?: string; rate?: number; onend: (() => void) | null; onerror: (() => void) | null }) | null,
    private readonly audio: AudioDeps = {},
  ) {}
  private previousType: string | null = null;
  private clip: SilentClip | null = null;

  /**
   * Puts the page in media playback so iOS does not mute the speech with the ring/silent switch. Both: the Audio Session
   * API type 'playback' and a silent clip playing (the clip is an empirical workaround, not documented). Must run inside the tap.
   */
  private claimAudio(): void {
    // Both, each guarded on its own, because nothing documents which one makes speechSynthesis ignore the silent switch.
    try {
      const session = this.audio.session;
      if (session) {
        if (this.previousType === null) this.previousType = session.type;
        session.type = 'playback';
      }
    } catch { /* audio routing is best effort; speech still goes ahead */ }
    try {
      if (this.audio.makeClip) {
        this.clip ??= this.audio.makeClip();
        const started = this.clip.play();
        if (started && typeof (started as Promise<unknown>).catch === 'function') (started as Promise<unknown>).catch(() => {});
      }
    } catch { /* the clip is best effort too */ }
  }
  private releaseAudio(): void {
    try {
      if (this.previousType !== null && this.audio.session) this.audio.session.type = this.previousType;
    } catch { /* nothing to restore */ }
    this.previousType = null;
    try { this.clip?.pause(); } catch { /* nothing to pause */ }
  }

  get supported(): boolean {
    return !!this.synth && !!this.makeUtterance;
  }
  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
  private set(p: boolean) {
    if (this.playing === p) return;
    this.playing = p;
    this.listeners.forEach((f) => f());
  }
  /**
   * True when a tap can be heard: the browser can speak and either the voice list has not loaded yet (iOS Safari reports
   * it empty until later; the utterance then uses the system voice for its language) or it holds an on-device English voice.
   * False only when the list is loaded and has no on-device English voice, so the button is hidden rather than dead.
   */
  get canRead(): boolean {
    if (!this.synth || !this.makeUtterance) return false;
    try {
      const voices = this.synth.getVoices();
      return voices.length === 0 || bestVoice(voices) !== undefined;
    } catch { return true; }
  }
  /** Calls `fn` when the browser's voice list changes. Returns the unsubscribe. */
  watchVoices(fn: () => void): () => void {
    const synth = this.synth;
    synth?.addEventListener?.('voiceschanged', fn);
    return () => synth?.removeEventListener?.('voiceschanged', fn);
  }
  /**
   * Starts reading, or stops when it is already reading (a second tap). Must run synchronously inside the tap handler:
   * on iOS, speech started after an await or timer is not allowed.
   */
  toggle(text: string): void {
    if (!this.synth || !this.makeUtterance) return;
    if (this.playing) { this.stop(); return; }
    const voices = this.synth.getVoices();
    const voice = bestVoice(voices);
    // A loaded list with no on-device English voice: say nothing rather than let the browser pick (possibly a remote) one.
    // An empty list is just "not loaded yet" (iOS): speak with the language alone and the device chooses its own voice.
    if (voices.length > 0 && !voice) return;
    // Only clear the queue when something is in it: cancel() straight before speak() can swallow the new utterance in WebKit.
    if (this.synth.speaking || this.synth.pending) this.synth.cancel();
    const u = this.makeUtterance(text);
    if (voice) u.voice = voice;
    u.lang = voice?.lang ?? 'en-US';
    u.rate = 0.95;
    const done = () => { if (this.current === u) { this.current = null; this.releaseAudio(); this.set(false); } };
    u.onend = done;
    u.onerror = done;
    this.current = u;
    this.claimAudio();
    this.set(true);
    try { this.synth.speak(u); } catch { done(); }
  }
  stop(): void {
    this.current = null;
    this.releaseAudio();
    try { this.synth?.cancel(); } catch { /* nothing to stop */ }
    this.set(false);
  }
}

/** The browser's own synthesis, or a controller that reports "unsupported". */
export function browserReadAloud(): ReadAloud {
  if (typeof window === 'undefined' || !('speechSynthesis' in window) || typeof SpeechSynthesisUtterance === 'undefined') return new ReadAloud(null, null);
  return new ReadAloud(window.speechSynthesis as unknown as SpeechLike, (t) => new SpeechSynthesisUtterance(t) as never, {
    session: (navigator as { audioSession?: AudioSessionLike }).audioSession ?? null,
    makeClip: () => { const a = new Audio('/audio/silence.mp3'); a.loop = true; a.setAttribute('playsinline', ''); return a; },
  });
}
