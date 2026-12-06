import { chunkPairs, mirrorRows } from './printlayout';
import { filledCards, deckName, type Deck } from './deck';

/**
 * What the browser prints (src/styles/flashcards.css, @media print): cut-out card sheets with the backs mirrored so a
 * double-sided print lines up, then the list, then the answer key. On screen this is hidden.
 */
export function PrintSheets({ deck }: { deck: Deck }) {
  const cards = filledCards(deck);
  if (cards.length === 0) return null;
  const name = deckName(deck);
  const groups = chunkPairs(cards);
  const head = (withName: boolean) => (
    <div className="fc-print-head">
      <span className="fc-print-logo" role="img" aria-label="cueory" />
      <p className="fc-print-title">{name}</p>
      {withName ? (
        <span className="fc-print-name">
          Name<span className="fc-print-blank" data-name />
          Date<span className="fc-print-blank" data-date />
        </span>
      ) : null}
    </div>
  );
  return (
    <div className="fc-print" data-print-cards data-testid="flashcards-print">
      {groups.flatMap((group, index) => [
        <section key={`front-${index}`} className="fc-sheet" aria-label={`Cards, fronts, sheet ${index + 1}`} data-sheet="front">
          <div className="fc-cut-grid">
            {group.map((card) => (
              <div key={card.id} className="fc-cut-cell" data-side="front">{card.front}</div>
            ))}
          </div>
        </section>,
        <section key={`back-${index}`} className="fc-sheet" aria-label={`Cards, backs, sheet ${index + 1}`} data-sheet="back">
          <div className="fc-cut-grid">
            {mirrorRows(group, 2).map((card, place) => (
              <div key={card?.id ?? `gap-${place}`} className="fc-cut-cell" data-side="back">{card?.back}</div>
            ))}
          </div>
        </section>,
      ])}
      <section className="fc-sheet" data-flow aria-label="List" data-sheet="list">
        {head(true)}
        <ol className="fc-print-list">
          {cards.map((card, index) => (
            <li key={card.id} className="fc-print-row">
              <span>{index + 1}</span>
              <strong>{card.front}</strong>
              <span>{card.back}</span>
            </li>
          ))}
        </ol>
      </section>
      <section className="fc-sheet" data-flow aria-label="Answer key" data-sheet="key">
        {head(false)}
        <h2 className="fc-print-heading">Answer key</h2>
        <ol className="fc-print-list">
          {cards.map((card, index) => (
            <li key={card.id} className="fc-print-row fc-print-key">
              <span>{index + 1}</span>
              <span>{[card.front, card.back].filter((part) => part.trim() !== '').join(', ')}</span>
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}
