import { useEffect, useRef, useState } from 'react';

export interface ReadAloudPlayer {
  available(): boolean;
  toggle(text: string): unknown;
  stop(): void;
  subscribe(listener: (playing: boolean) => void): () => void;
}

export function useReadAloud(text: string, createPlayer: () => ReadAloudPlayer | undefined) {
  const playerRef = useRef<ReadAloudPlayer | undefined>(undefined);
  const [available, setAvailable] = useState(false);
  const [supported, setSupported] = useState(false);
  const [playing, setPlaying] = useState(false);

  useEffect(() => {
    const synthesis = window.speechSynthesis;
    const player = createPlayer();
    setSupported(!!player);
    if (!player) return;
    playerRef.current = player;
    const unsubscribe = player.subscribe(setPlaying);
    const updateAvailability = () => setAvailable(player.available());
    updateAvailability();
    synthesis.addEventListener?.('voiceschanged', updateAvailability);
    return () => {
      synthesis.removeEventListener?.('voiceschanged', updateAvailability);
      unsubscribe();
      player.stop();
      playerRef.current = undefined;
    };
  }, [createPlayer]);

  useEffect(() => {
    const player = playerRef.current;
    return () => { player?.stop(); };
  }, [text]);

  return { available, supported, playing, toggle: () => playerRef.current?.toggle(text) };
}
