import { Study } from '../../flashcards/Study.tsx';
import { Frame, type ScreenProps } from './Frame';

export default function CardsScreen({ view, phone, onExit }: ScreenProps<'cards'>) {
  return (
    <Frame view={view} phone={phone} onExit={onExit}>
      <div className="fc-app sa-fill" data-phone={phone ? '' : undefined} data-view="study">
        <div className="fc-body"><Study cards={view.cards} /></div>
      </div>
    </Frame>
  );
}
