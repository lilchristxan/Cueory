import { describe, expect, it } from 'vitest';
import { createSpeechPlayer } from '../../src/lib/read-aloud';

type Voice = { name: string };
type Spoken = { text: string; voice?: Voice; lang?: string; onend: (() => void) | null; onerror: (() => void) | null };

function rig(options: { cancelBeforeStart?: boolean; speaking?: boolean; pending?: boolean }) {
  const { cancelBeforeStart, speaking = false, pending = false } = options;
  const log: string[] = [];
  const player = createSpeechPlayer<Voice, Spoken>({
    synthesis: { speaking, pending, getVoices: () => [], speak: () => log.push('speak'), cancel: () => log.push('cancel') },
    makeUtterance: (text) => ({ text, onend: null, onerror: null }),
    selectVoice: () => ({ lang: 'en-US' }),
    cancelBeforeStart,
  });
  return { player, log };
}

describe('createSpeechPlayer: clearing the queue before it speaks', () => {
  it('cancelBeforeStart clears even an idle queue, before speaking', () => {
    const { player, log } = rig({ cancelBeforeStart: true });
    expect(player.toggle('hello')).toBe(true);
    expect(log).toEqual(['cancel', 'speak']);
  });
  it('without it, an idle queue is left alone', () => {
    const { player, log } = rig({});
    expect(player.toggle('hello')).toBe(true);
    expect(log).toEqual(['speak']);
  });
  it.each([{ speaking: true }, { pending: true }])('without it, a busy queue is still cleared: %o', (state) => {
    const { player, log } = rig(state);
    player.toggle('hello');
    expect(log).toEqual(['cancel', 'speak']);
  });
});
