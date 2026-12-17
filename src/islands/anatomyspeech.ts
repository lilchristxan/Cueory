/**
 * Say a structure's official name aloud (Task 178, part B), with the browser's own speech synthesis only: no network,
 * no third party, nothing added to the content security policy. Where the browser has no speech synthesis, every
 * function is a harmless no-op, so the "say it" button can simply stay hidden (`canSpeak()` is false).
 *
 * The words spoken are exactly the text given (the source file's name); pronunciation is the browser voice's own.
 */

/** The parts of SpeechSynthesis the lab uses, so tests can pass a fake and the island can pass the real one. */
export interface SpeechLike {
  speak(utterance: SpeechSynthesisUtterance): void;
  cancel(): void;
  resume?(): void;
  getVoices?(): SpeechSynthesisVoice[];
  readonly speaking?: boolean;
  readonly pending?: boolean;
  readonly paused?: boolean;
}

export interface SpeakOptions {
  /** A BCP 47 language tag; the lab's content is English. */
  lang?: string;
  /** 0.1 to 10; names are easier to catch a little slower than the default 1. */
  rate?: number;
  /** A specific voice (the question pages pick the device's best one, readaloud.ts). Left out: the browser's default. */
  voice?: SpeechSynthesisVoice | null;
  /** Called once when speaking ends, is cut off, or fails: the "playing" state of a button follows it. */
  onEnd?: () => void;
}

type UtteranceFactory = new (text: string) => SpeechSynthesisUtterance;

function defaultSynthesis(): SpeechLike | undefined {
  if (typeof window === 'undefined') return undefined;
  const synthesis = (window as { speechSynthesis?: unknown }).speechSynthesis;
  return synthesis && typeof (synthesis as SpeechLike).speak === 'function' ? (synthesis as SpeechLike) : undefined;
}

function defaultUtterance(): UtteranceFactory | undefined {
  if (typeof window === 'undefined') return undefined;
  const factory = (window as { SpeechSynthesisUtterance?: unknown }).SpeechSynthesisUtterance;
  return typeof factory === 'function' ? (factory as UtteranceFactory) : undefined;
}

/** True when this browser can speak: it has speechSynthesis and the utterance class. */
export function canSpeak(synthesis: SpeechLike | undefined = defaultSynthesis(), utterance = defaultUtterance()): boolean {
  return synthesis !== undefined && utterance !== undefined;
}

/** Safari drops an utterance nothing refers to while it is still being said, so the latest one is kept here. */
let current: SpeechSynthesisUtterance | null = null;

/**
 * The installed voice that best fits `lang`: an exact language match first, then the same base language, preferring the
 * device's own voices. iOS Safari can stay silent for an utterance whose language has no voice, so one is chosen
 * when the browser lists voices; null when none is listed (the browser's default then applies).
 */
export function pickVoice(voices: readonly SpeechSynthesisVoice[], lang: string): SpeechSynthesisVoice | null {
  const wanted = lang.toLowerCase().replace('_', '-');
  const base = wanted.split('-')[0]!;
  const score = (voice: SpeechSynthesisVoice) => {
    const tag = (voice.lang || '').toLowerCase().replace('_', '-');
    const match = tag === wanted ? 3 : tag.split('-')[0] === base ? 2 : 0;
    if (match === 0) return 0;
    return match * 4 + (voice.localService ? 2 : 0) + (voice.default ? 1 : 0);
  };
  let best: SpeechSynthesisVoice | null = null;
  let bestScore = 0;
  for (const voice of voices) {
    const value = score(voice);
    if (value > bestScore) {
      best = voice;
      bestScore = value;
    }
  }
  return best;
}

/**
 * Speak `text`, stopping anything still being said first so a quick second tap never queues names up. Returns true
 * when the browser was asked to speak, false when it cannot (or the text is blank). Never throws: a browser that
 * refuses to speak leaves the lab working as before.
 */
export function speak(
  text: string,
  options: SpeakOptions = {},
  synthesis: SpeechLike | undefined = defaultSynthesis(),
  Utterance = defaultUtterance(),
): boolean {
  const words = text.trim();
  if (!words || !synthesis || !Utterance) return false;
  try {
    const utterance = new Utterance(words);
    utterance.lang = options.lang ?? 'en';
    if (options.rate !== undefined) utterance.rate = Math.min(10, Math.max(0.1, options.rate));
    // No voice asked for: take the best listed one for the language (voices can load late; none listed is fine).
    const voice = options.voice ?? pickVoice(synthesis.getVoices?.() ?? [], utterance.lang);
    if (voice) {
      utterance.voice = voice;
      if (voice.lang) utterance.lang = voice.lang;
    }
    if (options.onEnd) {
      utterance.onend = options.onEnd;
      utterance.onerror = options.onEnd;
    }
    // iOS Safari needs speak() inside the tap itself, so nothing here waits. An idle engine is not cancelled first:
    // cancel() straight before speak() can swallow the utterance there. A paused one is woken up.
    if (synthesis.speaking || synthesis.pending) synthesis.cancel();
    if (synthesis.paused) synthesis.resume?.();
    current = utterance;
    synthesis.speak(utterance);
    return true;
  } catch {
    return false;
  }
}

/** Stop speaking; a no-op when the browser cannot speak. */
export function stop(synthesis: SpeechLike | undefined = defaultSynthesis()): void {
  try {
    synthesis?.cancel();
  } catch {
    // Nothing to stop.
  }
}
