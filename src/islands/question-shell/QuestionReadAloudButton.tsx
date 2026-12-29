import { canSpeak } from '../anatomyspeech';
import { createReadAloud, hasLocalVoice } from '../readaloud';
import ReadAloudButton, { type ReadAloudVariant } from './ReadAloudButton';

const question: ReadAloudVariant = {
  createPlayer() {
    if (!canSpeak()) return;
    return { ...createReadAloud(), available: () => hasLocalVoice(window.speechSynthesis) };
  },
  className: 'read-aloud press inline-flex size-(--tap-min) shrink-0 items-center justify-center rounded-pill focus-visible:outline-2 focus-visible:outline-offset-2 border border-control text-ink hover:bg-surface',
  testId: 'read-aloud',
  label: 'Read aloud',
  unavailable: (
    <span className="inline-flex min-h-(--tap-min) items-center text-sm text-ink-soft" data-testid="read-aloud-unavailable">
      read aloud needs a voice installed on this device.
    </span>
  ),
  icon(playing) {
    return (
      <svg viewBox="0 0 24 24" className="size-6" fill="none" stroke="currentColor" strokeWidth={1.8}
        strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
        {playing ? <rect x="7" y="7" width="10" height="10" rx="1.5" /> : (
          <><path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4Z" /><path d="M15.5 9a4.2 4.2 0 0 1 0 6M18 6.5a8 8 0 0 1 0 11" /></>
        )}
      </svg>
    );
  },
};

export default function QuestionReadAloudButton({ text }: { text: string }) {
  return <ReadAloudButton text={text} variant={question} />;
}
