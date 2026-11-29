/**
 * Read a question and its choices aloud with the device's best voice. This builds on anatomyspeech.ts (the one speech
 * layer on the site: browser speechSynthesis only, no network); it only adds the wording, the voice choice and the
 * "playing" state a button needs. A second tap stops.
 */
import { canSpeak, speak, stop, type SpeechLike } from './anatomyspeech';

/** "stem. A: first choice. B: second choice." Letters make the choices easy to follow by ear. */
export function questionSpeech(stem: string, choices: readonly string[] = []): string {
  const clean = (text: string) => text.replace(/\s+/g, ' ').trim();
  const end = (text: string) => (/[.!?:]$/.test(text) ? text : `${text}.`);
  const parts = [clean(stem)].filter(Boolean).map(end);
  choices.forEach((choice, index) => {
    const words = clean(choice);
    if (words) parts.push(end(`${String.fromCharCode(65 + (index % 26))}: ${words}`));
  });
  return parts.join(' ');
}

/** The parts of a voice the scoring reads. */
export type VoiceLike = Pick<SpeechSynthesisVoice, 'name' | 'lang' | 'localService' | 'default'>;

const NICE_NAME = /(natural|neural|premium|enhanced|siri|google|samantha|ava|allison|jenny|aria|serena|daniel|karen)/i;

/**
 * The best voice for `lang`: same language first (an exact region ahead of a bare language), then natural-sounding
 * names, then the device's default. Only on-device voices (`localService === true`) are ever chosen, so the question
 * text is never handed to a remote speech service. Returns null when none qualifies; the caller then does not speak.
 */
export function bestVoice<T extends VoiceLike>(voices: readonly T[], lang = 'en-US'): T | null {
  const wanted = lang.toLowerCase();
  const base = wanted.split('-')[0]!;
  let best: T | null = null;
  let bestScore = 0;
  for (const voice of voices) {
    if (voice.localService !== true) continue;
    const voiceLang = voice.lang.toLowerCase().replace('_', '-');
    let score = 0;
    if (voiceLang === wanted) score += 100;
    else if (voiceLang.split('-')[0] === base) score += 60;
    else continue;
    if (NICE_NAME.test(voice.name)) score += 30;
    if (/(natural|neural|premium|enhanced)/i.test(voice.name)) score += 20;
    if (voice.default) score += 5;
    if (score > bestScore) {
      best = voice;
      bestScore = score;
    }
  }
  return best;
}

export interface ReadAloud {
  /** Starts reading `text`, or stops if it is already playing. Returns whether it is playing now. */
  toggle(text: string): boolean;
  stop(): void;
  isPlaying(): boolean;
  /** Called with the new state whenever it changes. Returns the unsubscribe function. */
  subscribe(listener: (playing: boolean) => void): () => void;
}

interface Deps {
  synthesis?: SpeechLike & { getVoices?: () => SpeechSynthesisVoice[] };
  Utterance?: new (text: string) => SpeechSynthesisUtterance;
  lang?: string;
}

/** One controller per question box. Pass fakes in tests. */
export function createReadAloud(deps: Deps = {}): ReadAloud {
  const synthesis = deps.synthesis ?? (typeof window !== 'undefined' ? (window as { speechSynthesis?: Deps['synthesis'] }).speechSynthesis : undefined);
  const Utterance = deps.Utterance ?? (typeof window !== 'undefined' ? (window as { SpeechSynthesisUtterance?: Deps['Utterance'] }).SpeechSynthesisUtterance : undefined);
  const listeners = new Set<(playing: boolean) => void>();
  let playing = false;
  let run = 0;
  const set = (value: boolean) => {
    if (playing === value) return;
    playing = value;
    for (const listener of [...listeners]) listener(value);
  };
  const halt = () => {
    run++;
    stop(synthesis);
    set(false);
  };
  return {
    toggle(text) {
      if (playing) {
        halt();
        return false;
      }
      if (!canSpeak(synthesis, Utterance)) return false;
      let voice: SpeechSynthesisVoice | null = null;
      try {
        voice = bestVoice(synthesis?.getVoices?.() ?? [], deps.lang ?? 'en-US');
      } catch {
        voice = null;
      }
      // No on-device voice: say nothing rather than fall back to the browser's default, which may be a remote one.
      if (!voice) return false;
      const mine = ++run;
      const started = speak(text, { lang: deps.lang ?? 'en-US', voice, onEnd: () => { if (mine === run) set(false); } }, synthesis, Utterance);
      if (started) set(true);
      return started;
    },
    stop: halt,
    isPlaying: () => playing,
    subscribe(listener) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
  };
}

/** True when the device has an on-device voice for `lang`: only then is read-aloud offered. */
export function hasLocalVoice(synthesis: { getVoices?: () => SpeechSynthesisVoice[] } | undefined, lang = 'en-US'): boolean {
  try {
    return bestVoice(synthesis?.getVoices?.() ?? [], lang) !== null;
  } catch {
    return false;
  }
}

/** Tells `listener` whether an on-device voice exists now and each time the browser's voice list changes. Returns the unsubscribe. */
export function watchLocalVoice(listener: (available: boolean) => void, lang = 'en-US'): () => void {
  const synth = typeof window === 'undefined' ? undefined : (window as { speechSynthesis?: SpeechSynthesis }).speechSynthesis;
  const look = () => listener(hasLocalVoice(synth, lang));
  look();
  synth?.addEventListener?.('voiceschanged', look);
  return () => synth?.removeEventListener?.('voiceschanged', look);
}
