/**
 * Read-aloud for question pages: the question and its choices are read with the device's best voice through the browser's
 * speechSynthesis. The speaker button shows a pulsing "playing" state, and a second tap stops it. The controller takes the
 * synthesis object as an argument so tests can pass a stand-in; with none (older browsers) it reports "unsupported".
 */

import { browserAudioDeps, type AudioDeps } from '../audio-route';
import { createSpeechPlayer } from '../read-aloud';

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
  if (parts.choices?.length) parts.choices.forEach((c, i) => lines.push(`Choice ${i + 1}. ${c.trim()}`));
  // Each line ends in a stop, without doubling one that is already there ("how many?" stays "how many?").
  return lines.map((l) => (/[.?!]$/.test(l) ? l : `${l}.`)).join(' ').replace(/\s+/g, ' ');
}

export type { AudioDeps, AudioSessionLike, SilentClip } from '../audio-route';

type MathUtterance = {
  voice?: VoiceLike;
  lang?: string;
  rate?: number;
  onend: (() => void) | null;
  onerror: (() => void) | null;
};

export class ReadAloud {
  private readonly player: ReturnType<typeof createSpeechPlayer<VoiceLike, MathUtterance>>;

  constructor(
    private readonly synth: SpeechLike | null,
    private readonly makeUtterance: ((text: string) => MathUtterance) | null,
    audio: AudioDeps = {},
  ) {
    this.player = createSpeechPlayer<VoiceLike, MathUtterance>({
      synthesis: synth,
      makeUtterance,
      selectVoice(voices) {
        const voice = bestVoice(voices);
        if (voices.length > 0 && !voice) return null;
        return { voice, lang: voice?.lang ?? 'en-US' };
      },
      rate: 0.95,
      audio,
    });
  }

  private get current() { return this.player.current; }
  get playing(): boolean { return this.player.isPlaying(); }
  get supported(): boolean { return !!this.synth && !!this.makeUtterance; }

  subscribe(fn: () => void): () => void { return this.player.subscribe(fn); }

  /** An empty list can fill in after load. A loaded list needs an on-device English voice. */
  get canRead(): boolean {
    if (!this.synth || !this.makeUtterance) return false;
    try {
      const voices = this.synth.getVoices();
      return voices.length === 0 || bestVoice(voices) !== undefined;
    } catch { return true; }
  }

  watchVoices(fn: () => void): () => void {
    const synth = this.synth;
    synth?.addEventListener?.('voiceschanged', fn);
    return () => synth?.removeEventListener?.('voiceschanged', fn);
  }

  toggle(text: string): void { this.player.toggle(text); }
  stop(): void { this.player.stop(); }
}

/** The browser's own synthesis, or a controller that reports "unsupported". */
export function browserReadAloud(): ReadAloud {
  if (typeof window === 'undefined' || !('speechSynthesis' in window) || typeof SpeechSynthesisUtterance === 'undefined') return new ReadAloud(null, null);
  return new ReadAloud(window.speechSynthesis as unknown as SpeechLike, (t) => new SpeechSynthesisUtterance(t) as never, browserAudioDeps());
}
