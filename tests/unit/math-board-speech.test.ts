import { describe, expect, it, vi } from 'vitest';
import { ReadAloud, bestVoice, readScript, type SpeechLike } from '../../src/lib/math-board/speech';
import { plainText, richParts } from '../../src/lib/math-board/rich';

const voices = [
  { name: 'Basic', lang: 'en-GB', localService: true },
  { name: 'Samantha', lang: 'en-US', localService: true },
  { name: 'Online Aria', lang: 'en-US', localService: false },
  { name: 'Thomas', lang: 'fr-FR', default: true, localService: true },
];

function fake() {
  const spoken: Array<{ text: string; onend: (() => void) | null; voice?: unknown }> = [];
  const synth: SpeechLike = { speak: (u) => void spoken.push(u as never), cancel: vi.fn(), getVoices: () => voices };
  const r = new ReadAloud(synth, (text) => ({ text, onend: null, onerror: null }) as never);
  return { r, spoken, synth };
}

describe('Read aloud', () => {
  it('prefers a quality US English voice', () => {
    expect(bestVoice(voices)?.name).toBe('Samantha');
    expect(bestVoice([{ name: 'x', lang: 'de-DE' }])).toBeUndefined();
    expect(bestVoice([{ name: 'x', lang: 'de-DE', default: true, localService: true }])).toBeUndefined();
    expect(bestVoice([{ name: 'Aria Natural', lang: 'en-US', localService: false }])).toBeUndefined();
  });
  it('reads the question and numbered choices', () => {
    expect(readScript({ text: 'How many tablets?', choices: ['1 tablet', '2 tablets'] })).toBe('How many tablets? Choice 1. 1 tablet. Choice 2. 2 tablets.');
  });
  it('shows a playing state, and a second tap stops', () => {
    const { r, spoken, synth } = fake();
    const seen: boolean[] = [];
    r.subscribe(() => seen.push(r.playing));
    r.toggle('hello');
    expect(r.playing).toBe(true);
    expect(spoken[0]!.voice).toMatchObject({ name: 'Samantha' });
    r.toggle('hello');
    expect(r.playing).toBe(false);
    expect(synth.cancel).toHaveBeenCalled();
    expect(seen).toEqual([true, false]);
  });
  it('stops when the speech ends', () => {
    const { r, spoken } = fake();
    r.toggle('x');
    spoken[0]!.onend!();
    expect(r.playing).toBe(false);
  });
  it('reports unsupported without a synthesis object and does nothing', () => {
    const r = new ReadAloud(null, null);
    expect(r.supported).toBe(false);
    r.toggle('x');
    expect(r.playing).toBe(false);
  });
});

describe('rich text', () => {
  it('splits strong pieces and strips other tags, never producing markup', () => {
    expect(richParts('<strong>10 mL</strong> is <em>right</em>')).toEqual([{ text: '10 mL', strong: true }, { text: ' is right', strong: false }]);
    expect(plainText('a <strong>b</strong> c')).toBe('a b c');
  });
});

describe('read aloud on iOS Safari', () => {
  function rig(list: typeof voices) {
    const calls: string[] = [];
    const spoken: Array<Record<string, unknown>> = [];
    let handler: (() => void) | undefined;
    let voiceList = list;
    const synth: SpeechLike = {
      speak: (u) => { calls.push('speak'); spoken.push(u as never); },
      cancel: () => { calls.push('cancel'); },
      getVoices: () => voiceList,
      addEventListener: (_t, l) => { handler = l; },
      removeEventListener: () => { handler = undefined; },
    };
    const r = new ReadAloud(synth, (text) => ({ text, onend: null, onerror: null }) as never);
    return { r, calls, spoken, setVoices: (v: typeof voices) => { voiceList = v; handler?.(); } };
  }

  it('speaks synchronously inside the tap handler', () => {
    const { r, calls } = rig(voices);
    const button = { click: () => r.toggle('hello') };
    button.click();
    expect(calls).toEqual(['speak']);
    expect(r.playing).toBe(true);
  });
  it('still speaks (language only) while the voice list is empty, then uses a voice once it loads', () => {
    const { r, spoken, setVoices } = rig([]);
    expect(r.canRead).toBe(true);
    r.toggle('hello');
    expect(spoken[0]).toMatchObject({ lang: 'en-US' });
    expect(spoken[0]!.voice).toBeUndefined();
    r.stop();
    setVoices(voices);
    r.toggle('hello');
    expect(spoken[1]).toMatchObject({ lang: 'en-US', voice: { name: 'Samantha' } });
  });
  it('does not cancel straight before speaking, and a second tap cancels', () => {
    const { r, calls } = rig(voices);
    r.toggle('hello');
    r.toggle('hello');
    expect(calls).toEqual(['speak', 'cancel']);
    expect(r.playing).toBe(false);
  });
  it('hides the button (canRead false) with no support, or a loaded list without an on-device English voice', () => {
    expect(new ReadAloud(null, null).canRead).toBe(false);
    const { r, setVoices } = rig([]);
    expect(r.canRead).toBe(true);
    setVoices([{ name: 'Thomas', lang: 'fr-FR', localService: true }]);
    expect(r.canRead).toBe(false);
  });
  it('keeps the utterance referenced until it ends', () => {
    const { r, spoken } = rig(voices);
    r.toggle('x');
    expect((r as unknown as { current: unknown }).current).toBe(spoken[0]);
    (spoken[0]!.onend as () => void)();
    expect((r as unknown as { current: unknown }).current).toBeNull();
    expect(r.playing).toBe(false);
  });
});

describe('read aloud keeps sound on with the silent switch', () => {
  function rigAudio(deps: ConstructorParameters<typeof ReadAloud>[2]) {
    const order: string[] = [];
    const spoken: Array<Record<string, unknown>> = [];
    const synth: SpeechLike = { speak: (u) => { order.push('speak'); spoken.push(u as never); }, cancel: () => {}, getVoices: () => voices };
    return { r: new ReadAloud(synth, (text) => ({ text, onend: null, onerror: null }) as never, deps), order, spoken };
  }
  it('sets audioSession to playback before speak, and restores it on end and on a second tap', () => {
    const order: string[] = [];
    let type = 'auto';
    const session = { get type() { return type; }, set type(v: string) { order.push(`type=${v}`); type = v; } };
    const { r, order: o, spoken } = rigAudio({ session });
    r.toggle('x');
    expect(order).toEqual(['type=playback']);
    expect(type).toBe('playback');
    (spoken[0]!.onend as () => void)();
    expect(type).toBe('auto');
    r.toggle('x');
    r.toggle('x');
    expect(type).toBe('auto');
    expect(o[0]).toBe('speak');
  });
  it('plays the silent clip alone before speak when there is no audioSession, and pauses it afterwards', () => {
    const log: string[] = [];
    const clip = { play: () => { log.push('play'); return Promise.resolve(); }, pause: () => { log.push('pause'); } };
    const synth: SpeechLike = { speak: () => { log.push('speak'); }, cancel: () => {}, getVoices: () => voices };
    const r = new ReadAloud(synth, (text) => ({ text, onend: null, onerror: null }) as never, { session: null, makeClip: () => clip });
    r.toggle('x');
    expect(log).toEqual(['play', 'speak']);
    r.toggle('x');
    expect(log).toEqual(['play', 'speak', 'pause']);
  });
  it('uses both the audio session and the silent clip when the session exists, restoring and pausing both', () => {
    const log: string[] = [];
    let type = 'auto';
    const session = { get type() { return type; }, set type(v: string) { log.push(`type=${v}`); type = v; } };
    const clip = { play: () => { log.push('play'); return Promise.resolve(); }, pause: () => { log.push('pause'); } };
    const synth: SpeechLike = { speak: () => { log.push('speak'); }, cancel: () => {}, getVoices: () => voices };
    const r = new ReadAloud(synth, (text) => ({ text, onend: null, onerror: null }) as never, { session, makeClip: () => clip });
    r.toggle('x');
    expect(log).toEqual(['type=playback', 'play', 'speak']);
    r.toggle('x');
    expect(log.slice(3)).toEqual(['type=auto', 'pause']);
  });
  it('a failing clip never blocks speech or the session change', () => {
    let type = 'auto';
    const session = { get type() { return type; }, set type(v: string) { type = v; } };
    const clip = { play: () => { throw new Error('no'); }, pause: () => { throw new Error('no'); } };
    const { r, spoken } = rigAudio({ session, makeClip: () => clip });
    r.toggle('x');
    expect(spoken).toHaveLength(1);
    expect(type).toBe('playback');
    r.toggle('x');
    expect(type).toBe('auto');
  });
  it('never lets an audio failure stop the speech', () => {
    const { r, spoken } = rigAudio({ session: { get type(): string { throw new Error('no'); }, set type(_v: string) { throw new Error('no'); } } });
    r.toggle('x');
    expect(spoken).toHaveLength(1);
  });
});
