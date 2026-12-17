/** Multiple choice with a cross-out beside each option: shared by the quiz and "is this safe?" pages. */
import { Icon, IconButton, Keycap } from './ScratchBoardParts';
import { verdict, type ChoiceState } from '../lib/math-board/choices';

export interface ChoiceListProps {
  choices: ReadonlyArray<string | { lead?: string; strong?: string; tail?: string }>;
  state: ChoiceState;
  rightIndex: number;
  onPick: (i: number) => void;
  onStrike: (i: number) => void;
  tight?: boolean;
  label: string;
}

const textOf = (c: ChoiceListProps['choices'][number]) => (typeof c === 'string' ? c : `${c.lead ?? ''}${c.strong ?? ''}${c.tail ?? ''}`);

export default function ChoiceList({ choices, state, rightIndex, onPick, onStrike, tight, label }: ChoiceListProps) {
  const v = verdict(state, rightIndex);
  return (
    <ul className="mb-choices" data-tight={tight ? 'true' : undefined} aria-label={label} data-testid="choices">
      {choices.map((c, i) => {
        const picked = state.pick === i;
        const struck = state.struck.includes(i);
        const mark = state.submitted && picked ? (v === 'right' ? 'right' : 'wrong') : undefined;
        const right = state.submitted && i === rightIndex;
        return (
          <li className="mb-choicerow" key={i}>
            <button
              type="button"
              className="mb-choice"
              aria-pressed={picked}
              data-v={mark ?? (right && v === 'wrong' ? 'answer' : undefined)}
              data-struck={struck ? 'true' : undefined}
              disabled={state.submitted}
              onClick={() => onPick(i)}
              data-testid={`choice-${i + 1}`}
            >
              <Keycap n={i + 1} />
              <span className="mb-choice-text">{struck ? <span className="sr-only">crossed out: </span> : null}{textOf(c)}</span>
              {mark === 'right' ? <span className="mb-choice-tail" data-tone="good"><Icon name="check" size={18} sw={2.4} />right</span> : null}
              {mark === 'wrong' ? <span className="mb-choice-tail" data-tone="bad"><Icon name="close" size={18} sw={2.4} />not this one</span> : null}
              {right && v === 'wrong' ? <span className="mb-choice-tail" data-tone="good"><Icon name="check" size={18} sw={2.4} />right call</span> : null}
            </button>
            <IconButton icon="strike" label={`cross out choice ${i + 1}`} variant="bare" isize={18} pressed={struck} onClick={() => onStrike(i)} testId={`strike-${i + 1}`} />
          </li>
        );
      })}
    </ul>
  );
}
