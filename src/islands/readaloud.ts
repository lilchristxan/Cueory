/**
 * Read a question and its choices aloud with the device's best voice. This builds on anatomyspeech.ts (the one speech
 * layer on the site: browser speechSynthesis only, no network); it only adds the wording, the voice choice and the
 * "playing" state a button needs. A second tap stops.
 */
import { canSpeak, type SpeechLike } from './anatomyspeech';
import { browserAudioDeps, type AudioDeps } from '../lib/audio-route';
import { createSpeechPlayer } from '../lib/read-aloud';

export { questionSpeech } from './question-shell/questionSpeech';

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
  const lang = deps.lang ?? 'en-US';
  return createSpeechPlayer<SpeechSynthesisVoice, SpeechSynthesisUtterance>({
    synthesis,
    makeUtterance: canSpeak(synthesis, Utterance) && Utterance ? text => new Utterance(text) : null,
    selectVoice(voices) {
      const voice = bestVoice(voices, lang);
      if (voices.length > 0 && !voice) return null;
      return { voice: voice ?? undefined, lang: voice?.lang || lang };
    },
    trimText: true,
    resumePaused: true,
    audio: deps.audio ?? browserAudioDeps(),
  });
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
