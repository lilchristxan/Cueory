import { useCallback, useState, type ReactNode } from 'react';

/**
 * Words for a `role="status"` region, and how to say new ones. The turn makes them a new element each time, so a screen
 * reader hears the same words again, such as the second import of one card.
 */
export function useAnnounce(): [words: ReactNode, say: (text: string) => void] {
  const [{ turn, text }, set] = useState({ turn: 0, text: '' });
  const say = useCallback((next: string) => set((last) => ({ turn: last.turn + 1, text: next })), []);
  return [<span key={turn}>{text}</span>, say];
}
