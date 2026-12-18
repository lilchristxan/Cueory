import { useRef } from 'react';
import { useDialog } from './flashcards/useDialog';

const KEYS: readonly (readonly [string, string])[] = [
  ['Space', 'Flip the card'],
  ['Left arrow, Right arrow', 'Back, next card'],
  ['1', 'Know it'],
  ['2', 'Still learning'],
  ['S', 'Star the card'],
  ['?', 'Show this list'],
];

/** The deck's keyboard shortcuts, opened with "?" (they used to sit as a bar under the deck). Escape or Close shuts it. */
export default function CardKeysDialog({ onClose }: { onClose: () => void }) {
  const root = useRef<HTMLDivElement>(null);
  useDialog(root, onClose);
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-ink/40 p-gutter">
      <div
        ref={root}
        role="dialog"
        aria-modal="true"
        aria-labelledby="card-keys-title"
        data-testid="card-keys-dialog"
        className="w-full max-w-md rounded-2xl border border-line bg-page p-6 shadow-card"
      >
        <div className="flex items-center justify-between gap-3">
          <h2 id="card-keys-title" className="text-lg font-bold">Keyboard shortcuts</h2>
          <button
            type="button"
            aria-label="Close"
            onClick={onClose}
            className="press inline-flex size-(--tap-min) shrink-0 items-center justify-center rounded-pill border border-line text-ink"
          >
            <svg aria-hidden="true" viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round">
              <path d="M6 6l12 12M18 6 6 18" />
            </svg>
          </button>
        </div>
        <dl className="mt-3 grid grid-cols-[auto_1fr] items-baseline gap-x-6 gap-y-2">
          {KEYS.map(([keys, does]) => (
            <div key={keys} className="contents">
              <dt><kbd className="rounded-sm border border-line bg-surface px-1.5 font-body text-ink">{keys}</kbd></dt>
              <dd>{does}</dd>
            </div>
          ))}
        </dl>
      </div>
    </div>
  );
}
