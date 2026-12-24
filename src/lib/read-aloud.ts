import { createAudioRoute, type AudioDeps } from './audio-route';

interface Utterance<Voice> {
  voice?: Voice | null;
  lang?: string;
  rate?: number;
  onend: ((event: never) => void) | null;
  onerror: ((event: never) => void) | null;
}

interface Synthesis<Voice, Spoken extends Utterance<Voice>> {
  speak(utterance: Spoken): void;
  cancel(): void;
  getVoices?(): Voice[];
  readonly speaking?: boolean;
  readonly pending?: boolean;
  readonly paused?: boolean;
  resume?(): void;
}

interface Options<Voice, Spoken extends Utterance<Voice>> {
  synthesis?: Synthesis<Voice, Spoken> | null;
  makeUtterance?: ((text: string) => Spoken) | null;
  selectVoice(voices: Voice[]): { voice?: Voice; lang: string } | null;
  rate?: number;
  trimText?: boolean;
  cancelBeforeStart?: boolean;
  resumePaused?: boolean;
  audio?: AudioDeps;
}

/** Keeps one utterance alive and releases its audio route even when speech is cancelled or fails. */
export function createSpeechPlayer<Voice, Spoken extends Utterance<Voice>>({
  synthesis, makeUtterance, selectVoice, rate, trimText, cancelBeforeStart, resumePaused, audio,
}: Options<Voice, Spoken>) {
  const route = createAudioRoute(audio);
  const listeners = new Set<(playing: boolean) => void>();
  let current: Spoken | null = null;
  let playing = false;

  function setPlaying(value: boolean) {
    if (playing === value) return;
    playing = value;
    for (const listener of [...listeners]) listener(value);
  }

  function stop() {
    current = null;
    route.release();
    try { synthesis?.cancel(); } catch { /* the browser has already stopped */ }
    setPlaying(false);
  }

  return {
    get current() { return current; },
    isPlaying: () => playing,
    toggle(text: string) {
      if (playing) {
        stop();
        return false;
      }
      const words = trimText ? text.trim() : text;
      if ((trimText && !words) || !synthesis || !makeUtterance) return false;
      try {
        const selection = selectVoice(synthesis.getVoices?.() ?? []);
        if (!selection) return false;
        const utterance = makeUtterance(words);
        if (selection.voice) utterance.voice = selection.voice;
        utterance.lang = selection.lang;
        if (rate !== undefined) utterance.rate = rate;
        const done = () => {
          if (current !== utterance) return;
          current = null;
          route.release();
          setPlaying(false);
        };
        utterance.onend = done;
        utterance.onerror = done;

        // Cancel only an occupied queue unless the caller has explicitly opted in. Safari can swallow a new utterance
        // if cancel precedes an idle start. The call stays in the original tap to retain iOS's user activation.
        if (cancelBeforeStart || synthesis.speaking || synthesis.pending) synthesis.cancel();
        if (resumePaused && synthesis.paused) synthesis.resume?.();
        current = utterance;
        route.claim();
        setPlaying(true);
        synthesis.speak(utterance);
      } catch {
        current = null;
        route.release();
        setPlaying(false);
      }
      return playing;
    },
    stop,
    subscribe(listener: (playing: boolean) => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
  };
}
