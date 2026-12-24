import { browserReadAloud } from '../../lib/math-board/speech';
import { IconButton } from '../ScratchBoardParts';
import ReadAloudButton, { type ReadAloudVariant } from './ReadAloudButton';

const math: ReadAloudVariant = {
  createPlayer() {
    const player = browserReadAloud();
    if (!player.supported) return;
    return {
      available: () => player.canRead,
      subscribe: update => player.subscribe(() => update(player.playing)),
      toggle: text => player.toggle(text),
      stop: () => player.stop(),
    };
  },
  testId: 'read-aloud',
  label: 'Read the question aloud',
  stopLabel: 'Stop reading aloud',
  button({ label, playing, toggle, testId }) {
    return <IconButton icon="speaker" label={label} variant="bare" playing={playing} pressed={playing} onClick={toggle} testId={testId} />;
  },
};

export default function MathReadAloudButton({ text }: { text: string }) {
  return <ReadAloudButton text={text} variant={math} />;
}
