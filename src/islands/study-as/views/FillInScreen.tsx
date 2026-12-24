import { Practice } from '../../fillin/Practice';
import type { ScreenProps } from './Frame';

/** Fill-in practice draws its own top bar, with its own way back. */
export default function FillInScreen({ view, phone, onExit }: ScreenProps<'fill-in'>) {
  return (
    <div className="fi-app" data-phone={phone ? '' : undefined} data-testid="study-as-fill-in">
      <Practice title={view.title} lines={view.lines} onExit={onExit} />
    </div>
  );
}
