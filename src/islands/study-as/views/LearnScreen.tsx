import LearnSession from '../../LearnSession';
import { Frame, type ScreenProps } from './Frame';

export default function LearnScreen({ view, phone, onExit }: ScreenProps<'learn'>) {
  return (
    <Frame view={view} phone={phone} onExit={onExit} flow>
      <div className="mx-auto w-full max-w-3xl px-gutter pb-section"><LearnSession cards={view.cards} onLeave={onExit} /></div>
    </Frame>
  );
}
