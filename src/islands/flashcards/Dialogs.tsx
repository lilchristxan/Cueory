import { useRef } from 'react';
import { Icon } from './icons';
import { useDialog } from './useDialog';

/** The keys, in two short lists. */
export function ShortcutsDialog({ onClose }: { onClose: () => void }) {
  const root = useRef<HTMLDivElement>(null);
  useDialog(root, onClose);
  return (
    <div className="fc-scrim">
      <div ref={root} className="fc-dialog" role="dialog" aria-modal="true" aria-labelledby="fc-keys-title" data-testid="flashcards-shortcuts">
        <div className="fc-dialog-head">
          <h2 id="fc-keys-title">Keyboard shortcuts</h2>
          <button type="button" className="fc-icon-button" aria-label="Close" onClick={onClose}>
            <Icon name="close" />
          </button>
        </div>
        <div className="fc-dialog-body">
          <h3 className="fc-keys-title">Editing</h3>
          <dl className="fc-keys">
            <dt>Alt + Up arrow, Alt + Down arrow</dt>
            <dd>Move the card</dd>
            <dt>Ctrl + Enter, Command + Enter</dt>
            <dd>Add a card</dd>
          </dl>
          <h3 className="fc-keys-title">Studying</h3>
          <dl className="fc-keys">
            <dt>Space</dt>
            <dd>Flip the card</dd>
            <dt>Left arrow, Right arrow</dt>
            <dd>Back, next card</dd>
            <dt>1</dt>
            <dd>Know it</dd>
            <dt>2</dt>
            <dd>Still learning</dd>
            <dt>S</dt>
            <dd>Star the card</dd>
          </dl>
        </div>
      </div>
    </div>
  );
}
