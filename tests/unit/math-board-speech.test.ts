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
