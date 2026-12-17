import { describe, expect, it } from 'vitest';
import { bestVoice, createReadAloud, hasLocalVoice, questionSpeech } from '../../src/islands/readaloud';

describe('questionSpeech', () => {
  it('reads the question, then each choice with its letter', () => {
    expect(questionSpeech('Which is first', ['Wash hands', 'Put on gloves.'])).toBe('Which is first. A: Wash hands. B: Put on gloves.');
  });
  it('tidies spaces, keeps question marks and skips empty choices', () => {
    expect(questionSpeech('  What  now? ', ['one', '  ', 'two'])).toBe('What now? A: one. C: two.');
  });
  it('reads a question with no choices', () => {
    expect(questionSpeech('Say it')).toBe('Say it.');
  });
});

const voice = (name: string, lang: string, extra: Partial<SpeechSynthesisVoice> = {}) =>
  ({ name, lang, localService: true, default: false, ...extra }) as SpeechSynthesisVoice;

describe('bestVoice', () => {
  it('prefers an exact-region natural voice over a plain one', () => {
    const plain = voice('Basic', 'en-US');
    const natural = voice('Microsoft Aria Online (Natural)', 'en-US');
    expect(bestVoice([plain, natural])).toBe(natural);
  });
  it('prefers the exact region over another English region', () => {
    const gb = voice('Daniel', 'en-GB');
    const us = voice('Fred', 'en-US');
    expect(bestVoice([gb, us])).toBe(us);
    expect(bestVoice([gb])).toBe(gb);
  });
  it('accepts underscores in the language tag and returns null for other languages', () => {
    const es = voice('Monica', 'es-ES');
    const us = voice('Fred', 'en_US');
    expect(bestVoice([es, us])).toBe(us);
    expect(bestVoice([es])).toBeNull();
    expect(bestVoice([])).toBeNull();
  });
});

describe('on-device voices only', () => {
  it('skips a remote voice even when it sounds better or is the default', () => {
    const remote = voice('Google US English (Natural)', 'en-US', { localService: false, default: true });
    const local = voice('Basic', 'en-US');
    expect(bestVoice([remote, local])).toBe(local);
    expect(bestVoice([local, remote])).toBe(local);
  });
  it('returns null for a remote-only list, so nothing falls back to a default voice', () => {
    const remote = voice('Cloud', 'en-US', { localService: false, default: true });
    expect(bestVoice([remote])).toBeNull();
    expect(hasLocalVoice({ getVoices: () => [remote] })).toBe(false);
    expect(hasLocalVoice({ getVoices: () => [remote, voice('Basic', 'en-US')] })).toBe(true);
    expect(hasLocalVoice(undefined)).toBe(false);
  });
  it('treats a missing localService flag as not local', () => {
    const unknown = { name: 'X', lang: 'en-US', default: true } as SpeechSynthesisVoice;
    expect(bestVoice([unknown])).toBeNull();
  });
});

class FakeUtterance {
  text: string; lang = ''; rate = 1; voice: unknown = null;
  onend: (() => void) | null = null; onerror: (() => void) | null = null;
  constructor(text: string) { this.text = text; }
}
function fake(voices: SpeechSynthesisVoice[] = []) {
  const spoken: FakeUtterance[] = [];
  const synthesis = {
    spoken, cancels: 0,
    speak(u: FakeUtterance) { spoken.push(u); },
    cancel() { this.cancels++; },
    getVoices: () => voices,
  };
  return { synthesis, spoken, Utterance: FakeUtterance as unknown as new (t: string) => SpeechSynthesisUtterance };
}

describe('createReadAloud', () => {
  it('starts playing with the best voice and goes back to idle when speech ends', () => {
    const best = voice('Aria Natural', 'en-US');
    const { synthesis, spoken, Utterance } = fake([voice('Basic', 'en-US'), best]);
    const player = createReadAloud({ synthesis: synthesis as never, Utterance });
    const seen: boolean[] = [];
    player.subscribe((p) => seen.push(p));
    expect(player.toggle('question. A: yes.')).toBe(true);
    expect(player.isPlaying()).toBe(true);
    expect(spoken[0]!.text).toBe('question. A: yes.');
    expect(spoken[0]!.voice).toBe(best);
    spoken[0]!.onend!();
    expect(player.isPlaying()).toBe(false);
    expect(seen).toEqual([true, false]);
  });
  it('stops on the second tap and ignores the cut-off utterance', () => {
    const { synthesis, spoken, Utterance } = fake([voice('Basic', 'en-US')]);
    const player = createReadAloud({ synthesis: synthesis as never, Utterance });
    player.toggle('hello');
    const first = spoken[0]!;
    const cancelsBefore = synthesis.cancels;
    expect(player.toggle('hello')).toBe(false);
    expect(player.isPlaying()).toBe(false);
    expect(synthesis.cancels).toBeGreaterThan(cancelsBefore);
    player.toggle('hello again');
    first.onend!();
    expect(player.isPlaying()).toBe(true);
  });
  it('does nothing, without throwing, where the browser cannot speak', () => {
    const player = createReadAloud({ synthesis: undefined, Utterance: undefined });
    expect(player.toggle('hello')).toBe(false);
    expect(player.isPlaying()).toBe(false);
    player.stop();
  });
  it('speaks nothing with a remote-only voice list, and does speak with a mixed one', () => {
    const remote = voice('Cloud', 'en-US', { localService: false, default: true });
    const only = fake([remote]);
    const none = createReadAloud({ synthesis: only.synthesis as never, Utterance: only.Utterance });
    expect(none.toggle('hello')).toBe(false);
    expect(none.isPlaying()).toBe(false);
    expect(only.spoken).toHaveLength(0);
    const local = voice('Basic', 'en-US');
    const mixed = fake([remote, local]);
    const player = createReadAloud({ synthesis: mixed.synthesis as never, Utterance: mixed.Utterance });
    expect(player.toggle('hello')).toBe(true);
    expect(mixed.spoken[0]!.voice).toBe(local);
  });
  it('stays idle for blank text', () => {
    const { synthesis, Utterance } = fake([voice('Basic', 'en-US')]);
    const player = createReadAloud({ synthesis: synthesis as never, Utterance });
    expect(player.toggle('   ')).toBe(false);
    expect(player.isPlaying()).toBe(false);
  });
});

describe('createReadAloud on iOS Safari', () => {
  const local = voice('Basic', 'en-US');
  function rig(voices: SpeechSynthesisVoice[], audio: Parameters<typeof createReadAloud>[0] extends infer D ? (D extends { audio?: infer A } ? A : never) : never) {
    const log: string[] = [];
    const spoken: FakeUtterance[] = [];
    const synthesis = { speak(u: FakeUtterance) { log.push('speak'); spoken.push(u); }, cancel() { log.push('cancel'); }, getVoices: () => voices };
    const player = createReadAloud({ synthesis: synthesis as never, Utterance: FakeUtterance as never, audio });
    return { player, log, spoken };
  }
  it('speaks synchronously in the tap, with the language alone while the voice list is empty', () => {
    const { player, log, spoken } = rig([], {});
    expect(player.toggle('hello')).toBe(true);
    expect(log).toEqual(['speak']);
    expect(spoken[0]).toMatchObject({ lang: 'en-US', voice: null });
    expect(hasLocalVoice({ getVoices: () => [] })).toBe(true);
  });
  it('does not cancel before speaking, and the second tap cancels', () => {
    const { player, log } = rig([local], {});
    player.toggle('hello');
    player.toggle('hello');
    expect(log).toEqual(['speak', 'cancel']);
  });
  it('sets the audio session and plays the silent clip before speak, restoring both on end and second tap', () => {
    const log: string[] = [];
    let type = 'auto';
    const session = { get type() { return type; }, set type(v: string) { log.push(`type=${v}`); type = v; } };
    const clip = { currentTime: 5, play: () => { log.push(`play@${clip.currentTime}`); return Promise.resolve(); }, pause: () => { log.push('pause'); } };
    const synthesis = { speak: (u: FakeUtterance) => { log.push('speak'); spoken.push(u); }, cancel: () => {}, getVoices: () => [local] };
    const spoken: FakeUtterance[] = [];
    const player = createReadAloud({ synthesis: synthesis as never, Utterance: FakeUtterance as never, audio: { session, makeClip: () => clip } });
    player.toggle('x');
    expect(log).toEqual(['type=playback', 'play@0', 'speak']);
    spoken[0]!.onend!();
    expect(type).toBe('auto');
    expect(log.slice(3)).toEqual(['type=auto', 'pause']);
    player.toggle('x');
    player.toggle('x');
    expect(type).toBe('auto');
  });
  it('a failing audio route never blocks speech', () => {
    const boom = () => { throw new Error('no'); };
    const { player, spoken } = rig([local], { session: { get type(): string { return boom(); }, set type(_v: string) { boom(); } }, makeClip: () => ({ play: boom, pause: boom }) });
    expect(player.toggle('x')).toBe(true);
    expect(spoken).toHaveLength(1);
    expect(player.toggle('x')).toBe(false);
  });
});
