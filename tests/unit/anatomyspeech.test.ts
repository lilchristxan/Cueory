import { describe, expect, it } from 'vitest';
import { canSpeak, pickVoice, speak, stop, type SpeechLike } from '../../src/islands/anatomyspeech';

/** A fake speechSynthesis that records what it was asked to say. */
function fakeSynthesis(): SpeechLike & { spoken: { text: string; lang: string; rate: number }[]; cancels: number } {
  return {
    spoken: [],
    cancels: 0,
    speak(utterance) {
      this.spoken.push({ text: utterance.text, lang: utterance.lang, rate: utterance.rate });
    },
    cancel() {
      this.cancels++;
    },
  };
}

/** A fake SpeechSynthesisUtterance with just the fields the lab sets. */
class FakeUtterance {
  text: string;
  lang = '';
  rate = 1;
  constructor(text: string) {
    this.text = text;
  }
}
const Utterance = FakeUtterance as unknown as new (text: string) => SpeechSynthesisUtterance;

describe('canSpeak', () => {
  it('is true only with both a synthesis object and an utterance class', () => {
    expect(canSpeak(fakeSynthesis(), Utterance)).toBe(true);
    expect(canSpeak(undefined, Utterance)).toBe(false);
    expect(canSpeak(fakeSynthesis(), undefined)).toBe(false);
  });

  it('is false in this test environment, which has no window.speechSynthesis', () => {
    expect(canSpeak()).toBe(false);
  });
});

describe('speak', () => {
  it('says the exact text in English, cancelling only when something is still being said', () => {
    const synthesis = fakeSynthesis();
    expect(speak('left ventricle', { lang: 'en' }, synthesis, Utterance)).toBe(true);
    expect(synthesis.spoken).toEqual([{ text: 'left ventricle', lang: 'en', rate: 1 }]);
    // An idle engine is not cancelled: on iOS Safari cancel() straight before speak() can swallow the utterance.
    expect(synthesis.cancels).toBe(0);
    const busy = Object.assign(fakeSynthesis(), { speaking: true });
    speak('aorta', {}, busy, Utterance);
    expect(busy.cancels).toBe(1);
    expect(busy.spoken).toHaveLength(1);
  });

  it('wakes a paused engine and speaks in the same call (no waiting, as iOS needs)', () => {
    let resumed = 0;
    const synthesis = Object.assign(fakeSynthesis(), { paused: true, resume: () => { resumed++; } });
    expect(speak('aorta', {}, synthesis, Utterance)).toBe(true);
    expect(resumed).toBe(1);
    expect(synthesis.spoken).toHaveLength(1);
  });

  it('uses a listed voice that fits the language', () => {
    const voices = [
      { lang: 'fr-FR', localService: true, default: false, name: 'fr' },
      { lang: 'en-GB', localService: false, default: false, name: 'remote' },
      { lang: 'en-US', localService: true, default: false, name: 'local' },
    ] as SpeechSynthesisVoice[];
    expect(pickVoice(voices, 'en')?.name).toBe('local');
    expect(pickVoice(voices, 'en-GB')?.name).toBe('remote');
    expect(pickVoice(voices, 'de')).toBeNull();
    expect(pickVoice([], 'en')).toBeNull();
    const synthesis = Object.assign(fakeSynthesis(), { getVoices: () => voices });
    const spoken: string[] = [];
    synthesis.speak = (u) => { spoken.push(`${(u.voice as unknown as { name: string }).name}:${u.lang}`); };
    speak('aorta', { lang: 'en' }, synthesis, Utterance);
    expect(spoken).toEqual(['local:en-US']);
  });

  it('defaults the language to en and clamps the rate', () => {
    const synthesis = fakeSynthesis();
    speak('heart', {}, synthesis, Utterance);
    speak('heart', { rate: 99 }, synthesis, Utterance);
    speak('heart', { rate: 0 }, synthesis, Utterance);
    expect(synthesis.spoken.map((s) => [s.lang, s.rate])).toEqual([['en', 1], ['en', 10], ['en', 0.1]]);
  });

  it('is a no-op without speech synthesis, for blank text, and when the browser throws', () => {
    expect(speak('heart', {}, undefined, Utterance)).toBe(false);
    expect(speak('heart', {}, fakeSynthesis(), undefined)).toBe(false);
    const synthesis = fakeSynthesis();
    expect(speak('   ', {}, synthesis, Utterance)).toBe(false);
    expect(synthesis.spoken).toEqual([]);
    const broken: SpeechLike = {
      speak() {
        throw new Error('not allowed');
      },
      cancel() {},
    };
    expect(speak('heart', {}, broken, Utterance)).toBe(false);
    expect(speak('heart')).toBe(false);
  });
});

describe('stop', () => {
  it('cancels, and does nothing without speech synthesis or when cancel throws', () => {
    const synthesis = fakeSynthesis();
    stop(synthesis);
    expect(synthesis.cancels).toBe(1);
    expect(() => stop(undefined)).not.toThrow();
    expect(() => stop()).not.toThrow();
    expect(() =>
      stop({
        speak() {},
        cancel() {
          throw new Error('gone');
        },
      }),
    ).not.toThrow();
  });
});
