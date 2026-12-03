/**
 * Read-aloud for question pages: the question and its choices are read with the device's best voice through the browser's
 * speechSynthesis. The speaker button shows a pulsing "playing" state, and a second tap stops it. The controller takes the
 * synthesis object as an argument so tests can pass a stand-in; with none (older browsers) it reports "unsupported".
 */

export interface SpeechLike {
  speak(u: unknown): void;
  cancel(): void;
  getVoices(): Array<{ name: string; lang: string; default?: boolean; localService?: boolean }>;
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
  if (parts.choices?.length) parts.choices.forEach((c, i) => lines.push(`Choice ${i + 1}. ${c.trim()}`));
  // Each line ends in a stop, without doubling one that is already there ("how many?" stays "how many?").
  return lines.map((l) => (/[.?!]$/.test(l) ? l : `${l}.`)).join(' ').replace(/\s+/g, ' ');
}

export class ReadAloud {
  playing = false;
  private listeners = new Set<() => void>();
  constructor(
    private readonly synth: SpeechLike | null,
    private readonly makeUtterance: ((text: string) => { voice?: unknown; lang?: string; rate?: number; onend: (() => void) | null; onerror: (() => void) | null }) | null,
  ) {}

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
  /** Starts reading, or stops when it is already reading (a second tap). */
  toggle(text: string): void {
    if (!this.synth || !this.makeUtterance) return;
    if (this.playing) { this.stop(); return; }
    this.synth.cancel();
    const u = this.makeUtterance(text);
    const voice = bestVoice(this.synth.getVoices());
    // No on-device voice: say nothing rather than let the browser pick (possibly a remote) one.
    if (!voice) return;
    u.voice = voice;
    u.lang = voice.lang;
    u.rate = 0.95;
    u.onend = () => this.set(false);
    u.onerror = () => this.set(false);
    this.set(true);
    this.synth.speak(u);
  }
  stop(): void {
    try { this.synth?.cancel(); } catch { /* nothing to stop */ }
    this.set(false);
  }
}

/** The browser's own synthesis, or a controller that reports "unsupported". */
export function browserReadAloud(): ReadAloud {
  if (typeof window === 'undefined' || !('speechSynthesis' in window) || typeof SpeechSynthesisUtterance === 'undefined') return new ReadAloud(null, null);
  return new ReadAloud(window.speechSynthesis as unknown as SpeechLike, (t) => new SpeechSynthesisUtterance(t) as never);
}
