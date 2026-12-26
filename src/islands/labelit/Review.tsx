import { useEffect, useRef, useState } from 'react';
import { ReviewShape, Stage, type Picture } from './Canvas';
import { Icon } from './icons';
import { cardAlt, maskLook, type Card, type Mode, type Rating, type Session, type Shape } from './model';

const RATINGS: { rating: Rating; name: string }[] = [
  { rating: 'again', name: 'Again' },
  { rating: 'hard', name: 'Hard' },
  { rating: 'good', name: 'Good' },
  { rating: 'easy', name: 'Easy' },
];

interface Props {
  picture: Picture;
  shapes: Shape[];
  cards: Card[];
  session: Session;
  mode: Mode;
  header: string;
  extra: string;
  onRate: (rating: Rating) => void;
  onRestart: () => void;
  onEdit: () => void;
}

export function Review({ picture, shapes, cards, session, mode, header, extra, onRate, onRestart, onEdit }: Props) {
  const [side, setSide] = useState<'front' | 'back'>('front');
  const [toggled, setToggled] = useState(false);
  const show = useRef<HTMLButtonElement>(null);
  const good = useRef<HTMLButtonElement>(null);
  const currentId = session.queue[0];
  const card = cards.find((c) => c.id === currentId);
  const number = Math.min(session.done + 1, session.total);

  useEffect(() => {
    setSide('front');
    setToggled(false);
  }, [currentId, session.done, session.tally.again, session.tally.hard]);

  useEffect(() => {
    if (side === 'back') good.current?.focus({ preventScroll: true });
    else show.current?.focus({ preventScroll: true });
  }, [side, currentId, session.tally.again, session.tally.hard]);

  // Space and Enter show the answer; 1 to 4 rate. Only when no button or field has focus, so they keep their own jobs.
  const onKey = useRef<(event: KeyboardEvent) => void>(() => {});
  onKey.current = (event) => {
    if (!card || event.altKey || event.ctrlKey || event.metaKey) return;
    // A click on a dialog's plain text leaves the focus on the page, so the key would act on the card behind it.
    if (document.querySelector('dialog[open], [role="dialog"][aria-modal="true"]')) return;
    if ((event.target as HTMLElement | null)?.closest?.('button, a, input, select, textarea, [role="dialog"], [role="radio"]')) return;
    if (side === 'front' && (event.key === ' ' || event.key === 'Enter')) {
      event.preventDefault();
      setSide('back');
    } else if (side === 'back' && ['1', '2', '3', '4'].includes(event.key)) {
      event.preventDefault();
      onRate(RATINGS[Number(event.key) - 1]!.rating);
    }
  };
  useEffect(() => {
    const handler = (event: KeyboardEvent) => onKey.current(event);
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, []);

  if (!card) {
    return (
      <div className="li-review">
        <div className="li-end" data-testid="review-done" role="status">
          <h2 className="li-header">{session.total === 0 ? 'No cards yet' : 'Session complete'}</h2>
          {session.total > 0 && <p>{`${session.total} of ${session.total} done`}</p>}
          <div className="li-end-actions">
            <button type="button" className="li-pill" data-quiet="" onClick={onEdit}>
              Back to editing
            </button>
            {session.total > 0 && (
              <button type="button" className="li-pill" onClick={onRestart}>
                Review again
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="li-review" data-testid="review" data-side={side}>
      {header.trim() && <h2 className="li-header">{header}</h2>}
      <Stage picture={picture} variant="review" stageRef={() => {}} label={`${picture.alt}. ${cardAlt(number, session.total, side)}`}>
        {(size) => (
          <>
            {shapes.map((shape) => (
              <ReviewShape key={shape.id} shape={shape} size={size} look={maskLook(shape, card, mode, side, toggled)} />
            ))}
          </>
        )}
      </Stage>
      {side === 'back' && extra.trim() && <p className="li-extra">{extra}</p>}
      {/* The keys make "Toggle masks" a new button. Without them React repainted the dark "Show answer" button into it, and
          while its background faded the dark words stood on the old dark color. */}
      {side === 'front' ? (
        <div key="front" className="li-foot">
          <button ref={show} type="button" className="li-pill" aria-keyshortcuts="Space" onClick={() => setSide('back')}>
            Show answer
          </button>
        </div>
      ) : (
        <div key="back" className="li-foot">
          <button type="button" className="li-pill" data-quiet="" data-low="" aria-pressed={toggled} onClick={() => setToggled(!toggled)}>
            <Icon name="eye" size={20} />
            Toggle masks
          </button>
          <div className="li-rates">
            {RATINGS.map(({ rating, name }, index) => (
              <button
                key={rating}
                ref={rating === 'good' ? good : undefined}
                type="button"
                className="li-rate"
                data-strong={rating === 'good' || undefined}
                aria-keyshortcuts={String(index + 1)}
                onClick={() => onRate(rating)}
              >
                {name}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
