import { createSpeechPlayer } from '../../lib/read-aloud';
import { canSpeak } from '../anatomyspeech';
import { pickVoice } from '../speech';
import ReadAloudButton, { type ReadAloudVariant } from './ReadAloudButton';

const card: ReadAloudVariant = {
  createPlayer() {
    const synthesis = window.speechSynthesis;
    const Utterance = window.SpeechSynthesisUtterance;
    if (!canSpeak(synthesis, Utterance)) return;
    const cardVoice = (voices: SpeechSynthesisVoice[]) =>
      pickVoice(voices, navigator.languages ?? [], document.documentElement.lang || 'en');
    const player = createSpeechPlayer<SpeechSynthesisVoice, SpeechSynthesisUtterance>({
      synthesis,
      makeUtterance: words => new Utterance(words),
      selectVoice(voices) {
        const voice = cardVoice(voices);
        return voice ? { voice, lang: voice.lang } : null;
      },
      cancelBeforeStart: true,
    });
    return { ...player, available: () => !!cardVoice(synthesis.getVoices()) };
  },
  className: 'press inline-flex size-(--tap-min) shrink-0 items-center justify-center rounded-pill text-ink-soft hover:text-ink',
  testId: 'speak-button',
  label: 'Read This card aloud',
  icon(playing) {
    return (
      <svg aria-hidden="true" viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
        <path d="M4 10v4h3l5 4V6L7 10H4Z" />
        {playing ? <path d="M16 9v6M19.5 9v6" /> : <path d="M16 9a4 4 0 0 1 0 6M18.5 6.5a8 8 0 0 1 0 11" />}
      </svg>
    );
  },
};

export default function CardReadAloudButton({ text, what }: { text: string; what?: string }) {
  return <ReadAloudButton text={text} variant={card} what={what} />;
}
