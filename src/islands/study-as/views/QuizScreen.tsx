import { Taker } from '../../practicequiz/Taker';
import { Frame, type ScreenProps } from './Frame';

const ignore = () => {};

export default function QuizScreen({ view, phone, onExit }: ScreenProps<'quiz'>) {
  return (
    <Frame view={view} phone={phone} onExit={onExit} ownHeading>
      <div className="pq-main" data-view="take"><Taker quiz={view.quiz} onEdit={onExit} editLabel="Back to editing" onPhase={ignore} /></div>
    </Frame>
  );
}
