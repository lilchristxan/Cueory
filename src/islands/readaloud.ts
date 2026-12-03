/**
 * Read a question and its choices aloud with the device's best voice. This builds on anatomyspeech.ts (the one speech
 * layer on the site: browser speechSynthesis only, no network); it only adds the wording, the voice choice and the
 * "playing" state a button needs. A second tap stops.
 */
import { canSpeak, speak, stop, type SpeechLike } from './anatomyspeech';
import { browserAudioDeps, createAudioRoute, type AudioDeps } from '../lib/audio-route';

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
  /** The audio routing (audio session and silent clip); the browser's own when left out. */
  audio?: AudioDeps;
}

/** One controller per question box. Pass fakes in tests. */
export function createReadAloud(deps: Deps = {}): ReadAloud {
  const synthesis = deps.synthesis ?? (typeof window !== 'undefined' ? (window as { speechSynthesis?: Deps['synthesis'] }).speechSynthesis : undefined);
  const Utterance = deps.Utterance ?? (typeof window !== 'undefined' ? (window as { SpeechSynthesisUtterance?: Deps['Utterance'] }).SpeechSynthesisUtterance : undefined);
  const route = createAudioRoute(deps.audio ?? browserAudioDeps());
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
    route.release();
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
      let voices: SpeechSynthesisVoice[] = [];
      try {
        voices = synthesis?.getVoices?.() ?? [];
      } catch {
        voices = [];
      }
      const voice = bestVoice(voices, deps.lang ?? 'en-US');
      // A loaded list with no on-device voice: say nothing rather than fall back to the browser's default, which may be a
      // remote one. An empty list is just "not loaded yet" (iOS Safari): speak with the language alone, the device picks.
      if (voices.length > 0 && !voice) return false;
      const mine = ++run;
      // Only clear the queue when something is in it; cancel() straight before speak() can swallow the new utterance in WebKit.
      try { if (synthesis?.speaking || synthesis?.pending) synthesis.cancel(); } catch { /* nothing to clear */ }
      // Everything above and below runs synchronously inside the tap: iOS refuses speech started after an await or timer.
      route.claim();
      const end = () => { if (mine === run) { route.release(); set(false); } };
      const started = speak(text, { lang: deps.lang ?? 'en-US', voice, cancelFirst: false, onEnd: end }, synthesis, Utterance);
      if (started) set(true);
      else route.release();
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

/** True when read-aloud can be heard: an on-device voice for `lang`, or a voice list that has not loaded yet. */
export function hasLocalVoice(synthesis: { getVoices?: () => SpeechSynthesisVoice[] } | undefined, lang = 'en-US'): boolean {
  try {
    if (!synthesis?.getVoices) return false;
    const voices = synthesis.getVoices();
    // An empty list means "not loaded yet" (iOS Safari): offer the button, speech then uses the device's own voice.
    return voices.length === 0 || bestVoice(voices, lang) !== null;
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
