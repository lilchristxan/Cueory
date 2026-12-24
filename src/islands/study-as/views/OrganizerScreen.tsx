import OrganizerBoard from '../../OrganizerBoard';
import { Frame, type ScreenProps } from './Frame';

export default function OrganizerScreen({ view, phone, onExit }: ScreenProps<'organizer'>) {
  return (
    <Frame view={view} phone={phone} onExit={onExit}>
      <div className="pq-main"><div className="mx-auto max-w-prose"><OrganizerBoard set={view.sort} keep={false} /></div></div>
    </Frame>
  );
}
