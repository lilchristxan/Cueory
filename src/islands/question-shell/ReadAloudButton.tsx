import type { ReactNode } from 'react';
import { useReadAloud, type ReadAloudPlayer } from './useReadAloud';

interface PlaybackButtonProps {
  label: string;
  playing: boolean;
  toggle(): void;
  testId: string;
}

export type ReadAloudVariant = {
  createPlayer(): ReadAloudPlayer | undefined;
  testId: string;
  label: string;
  stopLabel?: string;
  unavailable?: ReactNode;
} & (
  | { button(props: PlaybackButtonProps): ReactNode }
  | { className: string; icon(playing: boolean): ReactNode }
);

export default function ReadAloudButton({ text, variant, what }: {
  text: string;
  variant: ReadAloudVariant;
  what?: string;
}) {
  const { available, supported, playing, toggle } = useReadAloud(text, variant.createPlayer);
  if (!supported) return null;
  if (!available) return variant.unavailable ?? null;

  const label = playing ? variant.stopLabel ?? 'Stop reading' : what ? `Read ${what} aloud` : variant.label;
  if ('button' in variant) return variant.button({ label, playing, toggle, testId: variant.testId });

  return (
    <button type="button" aria-pressed={playing} aria-label={label} onClick={toggle}
      data-testid={variant.testId} className={variant.className}>
      {variant.icon(playing)}
    </button>
  );
}
