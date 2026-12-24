import { useMemo, useRef, useState } from 'react';
import { csvToCards } from './csv';
import { Icon } from './icons';
import { useDialog } from './useDialog';

const cardsWord = (count: number) => `${count} ${count === 1 ? 'card' : 'cards'}`;

/** Import cards from pasted text or a CSV file: a header row front,back, then one card a row. Nothing leaves the browser. */
export function ImportDialog({ onClose, onImport }: { onClose: () => void; onImport: (cards: Array<{ front: string; back: string }>) => void }) {
  const root = useRef<HTMLDivElement>(null);
  const [tab, setTab] = useState<'paste' | 'file'>('paste');
  const [text, setText] = useState('');
  const [fileError, setFileError] = useState('');
  const parsed = useMemo(() => csvToCards(text), [text]);
  // A file that was refused leaves nothing to import, even after a good one. Text on the Paste tab is kept.
  const cards = tab === 'file' && fileError ? [] : parsed.cards;
  useDialog(root, onClose);

  const readFile = async (file: File | undefined) => {
    setFileError('');
    if (!file) return;
    if (file.size > 2_000_000) {
      setFileError('That file is too large. Choose a file under 2 MB.');
      return;
    }
    try {
      const read = await file.text();
      setText(read);
      if (csvToCards(read).cards.length === 0) setFileError('That file has no cards.');
    } catch {
      setFileError('That file could not be read.');
    }
  };

  return (
    <div className="fc-scrim">
      <div ref={root} className="fc-dialog" role="dialog" aria-modal="true" aria-labelledby="fc-import-title" data-testid="flashcards-import">
        <div className="fc-dialog-head">
          <h2 id="fc-import-title">Import cards</h2>
          <button type="button" className="fc-icon-button" aria-label="Close" onClick={onClose}>
            <Icon name="close" />
          </button>
        </div>
        <div className="fc-tabs" role="tablist" aria-label="Import source">
          {(['paste', 'file'] as const).map((id) => (
            <button
              key={id}
              type="button"
              role="tab"
              id={`fc-tab-${id}`}
              className="fc-tab"
              aria-selected={tab === id}
              aria-controls="fc-import-panel"
              tabIndex={tab === id ? 0 : -1}
              onClick={() => setTab(id)}
              onKeyDown={(event) => {
                if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
                  event.preventDefault();
                  const next = id === 'paste' ? 'file' : 'paste';
                  setTab(next);
                  requestAnimationFrame(() => document.getElementById(`fc-tab-${next}`)?.focus());
                }
              }}
            >
              {id === 'paste' ? 'Paste' : 'File'}
            </button>
          ))}
        </div>
        <div className="fc-dialog-body" role="tabpanel" id="fc-import-panel" aria-labelledby={`fc-tab-${tab}`}>
          {tab === 'paste' ? (
            <>
              <label className="fc-label" htmlFor="fc-paste">Paste your cards</label>
              <textarea id="fc-paste" className="fc-paste" value={text} onChange={(event) => setText(event.target.value)} spellCheck={false} />
            </>
          ) : (
            <>
              <label className="fc-label" htmlFor="fc-file">CSV file</label>
              <input id="fc-file" className="fc-file-input" type="file" accept=".csv,.txt,text/csv,text/plain" aria-invalid={fileError ? true : undefined} aria-describedby={fileError ? 'fc-file-error' : undefined} onChange={(event) => void readFile(event.target.files?.[0])} />
              {fileError ? <p id="fc-file-error" className="fc-error" role="alert">{fileError}</p> : null}
            </>
          )}
          <div className="fc-preview">
            <span>Preview</span>
            <span role="status" data-testid="flashcards-import-count">{cardsWord(cards.length)}</span>
          </div>
        </div>
        <div className="fc-dialog-foot">
          <button type="button" className="fc-button" data-quiet onClick={onClose}>Cancel</button>
          <button type="button" className="fc-button" aria-disabled={cards.length === 0 ? true : undefined} onClick={() => cards.length > 0 && onImport(cards)}>
            Import {cardsWord(cards.length)}
          </button>
        </div>
      </div>
    </div>
  );
}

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
