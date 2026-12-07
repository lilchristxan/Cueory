import { useEffect, useMemo, useRef, useState } from 'react';
import { cardKeyAction } from '../cardkeys';
import SpeakButton from '../SpeakButton';
import type { Card } from './deck';
import { Icon } from './icons';
import { advance, back, buildRound, countOf, currentId, flip, isFinished, learningRound, mark, marked, startRound, type Round } from './study';

/**
 * Studying a set: flip a card, mark it known or still learning, go on. The starred cards and the round live in this
 * tab only. Keys: Space flips, the arrows go back and on, 1 and 2 mark, S stars (src/islands/cardkeys.ts).
 */
export function Study({ cards }: { cards: Card[] }) {
  const [shuffle, setShuffle] = useState(false);
  const [starredOnly, setStarredOnly] = useState(false);
  const [starred, setStarred] = useState<ReadonlySet<string>>(() => new Set());
  const [round, setRound] = useState<Round>(() => startRound(cards.map((card) => card.id)));
  const byId = useMemo(() => new Map(cards.map((card) => [card.id, card])), [cards]);
  const fill = useRef<HTMLSpanElement>(null);

  const restart = (nextShuffle: boolean, nextStarredOnly: boolean, nextStarred: ReadonlySet<string> = starred) => {
    setRound(startRound(buildRound(cards, nextStarred, { shuffle: nextShuffle, starredOnly: nextStarredOnly })));
  };

  const card = byId.get(currentId(round) ?? '') ?? null;
  const finished = isFinished(round);
  const total = round.order.length;

  const toggleStar = () => {
    if (!card) return;
    const next = new Set(starred);
    if (next.has(card.id)) next.delete(card.id);
    else next.add(card.id);
    setStarred(next);
  };

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (document.querySelector('[role="dialog"]')) return;
      const action = cardKeyAction(event);
      if (!action) return;
      event.preventDefault();
      if (action === 'flip') setRound((r) => flip(r));
      else if (action === 'back') setRound((r) => back(r));
      else if (action === 'advance') setRound((r) => advance(r));
      else if (action === 'know') setRound((r) => mark(r, 'known'));
      else if (action === 'learning') setRound((r) => mark(r, 'learning'));
      else if (action === 'star') toggleStar();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const starredCount = cards.filter((c) => starred.has(c.id)).length;
  const done = marked(round);
  const learning = countOf(round, 'learning');
  const known = countOf(round, 'known');

  // The fill's width goes in as a custom property through the style object, which the content security policy allows.
  useEffect(() => {
    fill.current?.style.setProperty('--fc-fill', `${total === 0 ? 0 : Math.round((done / total) * 100)}%`);
  }, [done, total]);

  return (
    <div className="fc-study" data-testid="flashcards-study">
      <div className="fc-options" role="group" aria-label="Study options">
        <button
          type="button"
          className="fc-round-toggle"
          aria-label="Shuffle"
          aria-pressed={shuffle}
          onClick={() => {
            setShuffle(!shuffle);
            restart(!shuffle, starredOnly);
          }}
        >
          <Icon name="shuffle" />
        </button>
        <button
          type="button"
          className="fc-round-toggle"
          aria-label={`Only starred cards, ${starredCount}`}
          aria-pressed={starredOnly}
          aria-disabled={!starredOnly && starredCount === 0 ? true : undefined}
          onClick={() => {
            if (!starredOnly && starredCount === 0) return;
            setStarredOnly(!starredOnly);
            restart(shuffle, !starredOnly);
          }}
        >
          <Icon name="star" />
        </button>
      </div>
      <div className="fc-progress-row">
        <div className="fc-progress" role="progressbar" aria-label="Cards in this round" aria-valuemin={0} aria-valuemax={total} aria-valuenow={done}>
          <span ref={fill} />
        </div>
        <span className="fc-count" data-testid="flashcards-count">{done} / {total}</span>
      </div>
      {finished ? (
        <div className="fc-face" data-testid="flashcards-done">
          <div className="fc-done">
            <h2>Round complete</h2>
            <p>{known} known, {learning} still learning</p>
            <div className="fc-done-actions">
              {learning > 0 ? (
                <button type="button" className="fc-button" onClick={() => setRound(learningRound(round))}>Study still learning</button>
              ) : null}
              <button type="button" className="fc-button" data-quiet onClick={() => restart(shuffle, starredOnly)}>Start over</button>
            </div>
          </div>
        </div>
      ) : (
        <>
          <section className="fc-face" aria-label="Card" data-side={round.flipped ? 'back' : 'front'} data-testid="flashcards-face">
            <div className="fc-face-start">
              <button type="button" className="fc-icon-button fc-star" aria-label="Star" aria-pressed={card ? starred.has(card.id) : false} onClick={toggleStar}>
                <Icon name="star" size={22} />
              </button>
            </div>
            <div className="fc-face-end">
              <SpeakButton text={(round.flipped ? card?.back : card?.front) ?? ''} what="this card" />
            </div>
            <p className="fc-face-text" data-side={round.flipped ? 'back' : 'front'} aria-live="polite">
              {round.flipped ? card?.back : card?.front}
            </p>
          </section>
          <div className="fc-controls" role="group" aria-label="Card controls">
            <button type="button" className="fc-round-button" aria-label="Still learning" onClick={() => setRound(mark(round, 'learning'))}>
              <Icon name="close" size={24} />
            </button>
            <button type="button" className="fc-round-button" aria-label="Back" aria-disabled={round.index === 0 ? true : undefined} onClick={() => setRound(back(round))}>
              <Icon name="back" size={24} />
            </button>
            <button type="button" className="fc-flip" aria-label={round.flipped ? 'Show term' : 'Show answer'} onClick={() => setRound(flip(round))}>
              <Icon name="flip" size={28} />
            </button>
            <button type="button" className="fc-round-button" aria-label="Know it" onClick={() => setRound(mark(round, 'known'))}>
              <Icon name="check" size={24} />
            </button>
            <button type="button" className="fc-round-button" aria-label="Next card" onClick={() => setRound(advance(round))}>
              <Icon name="next" size={24} />
            </button>
          </div>
        </>
      )}
    </div>
  );
}
