import { useEffect, useMemo, useRef, useState, type DragEvent, type RefObject } from 'react';
import { csvTemplate, csvToQuestions, MAX_FILE_BYTES, pasteToQuestions, type Imported } from './csv';
import { Dialog } from './Dialog';
import { Icon } from './icons';
import { letter, type Question } from './quiz';

interface Props {
  onClose: () => void;
  onImport: (questions: Question[]) => void;
}

type Tab = 'paste' | 'file';

interface Loaded {
  name: string;
  result: Imported;
}

function Preview({ result, listRef }: { result: Imported; listRef?: RefObject<HTMLOListElement | null> }) {
  const found = result.items.length;
  return (
    <div className="pq-preview">
      <div className="pq-preview-head">
        <h3 className="pq-preview-title">Preview</h3>
        <span className="pq-preview-count" role="status" data-testid="pq-import-count">{result.questions.length} of {found} questions</span>
      </div>
      <ol ref={listRef} className="pq-preview-list" tabIndex={0} aria-label="Questions to import">
        {result.items.map((item, i) => (
          <li key={i} className="pq-preview-item">
            <span className="pq-preview-n">{i + 1}</span>
            <div>
              <div className="pq-preview-q">{item.question ? item.question.text : item.skipped.question || 'Question'}</div>
              {item.question ? (
                <ul className="pq-preview-choices">
                  {item.question.choices.map((choice, c) => (
                    <li key={choice.id} className="pq-preview-choice" data-correct={choice.correct ? '' : undefined}>
                      <span><span className="sr-only">{letter(c)}: </span>{choice.text}</span>
                      {choice.correct ? <span className="pq-preview-tag"><Icon name="check" size={16} />Correct</span> : null}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="pq-preview-skip"><Icon name="close" size={16} />{item.skipped.reason}</p>
              )}
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
}

/** Import questions from pasted text or a CSV, TSV or text file. Reading happens in the browser; nothing is uploaded. */
export function ImportDialog({ onClose, onImport }: Props) {
  const [tab, setTab] = useState<Tab>('paste');
  const [paste, setPaste] = useState('');
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [fileError, setFileError] = useState('');
  const [over, setOver] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const chooseButton = useRef<HTMLButtonElement>(null);
  const previewList = useRef<HTMLOListElement>(null);
  // Loading a file swaps the drop zone (and its focused Choose file button) for the preview, and "Choose another file"
  // swaps them back, unmounting itself. Each time, focus moves to what replaced it, so it never falls out of the dialog.
  const refocusChoose = useRef(false);

  useEffect(() => {
    if (loaded) {
      previewList.current?.focus();
      return;
    }
    if (!refocusChoose.current) return;
    refocusChoose.current = false;
    chooseButton.current?.focus();
  }, [loaded]);

  const pasted = useMemo(() => pasteToQuestions(paste), [paste]);
  const active: Imported | null = tab === 'paste' ? (paste.trim() ? pasted : null) : loaded?.result ?? null;
  const count = active?.questions.length ?? 0;

  const read = (file: File | undefined) => {
    if (!file) return;
    setFileError('');
    if (file.size > MAX_FILE_BYTES) return setFileError('This file is too large.');
    if (!/\.(csv|tsv|txt)$/i.test(file.name)) return setFileError('Use a .csv, .tsv or .txt file.');
    const reader = new FileReader();
    reader.onload = () => {
      const text = typeof reader.result === 'string' ? reader.result : '';
      const result = csvToQuestions(text, /\.tsv$/i.test(file.name) ? '\t' : undefined);
      // A file with only its header row has no error of its own, but there is nothing in it to import either.
      const error = result.error ?? (result.items.length === 0 ? 'This file has no questions.' : '');
      setFileError(error);
      setLoaded(error ? null : { name: file.name, result });
    };
    reader.onerror = () => setFileError('This file could not be read.');
    reader.readAsText(file);
  };

  const onDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setOver(false);
    read(event.dataTransfer.files[0]);
  };

  const downloadTemplate = () => {
    const url = URL.createObjectURL(new Blob([csvTemplate()], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'practice-quiz-template.csv';
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const importLabel = count === 0 ? 'Import questions' : `Import ${count} ${count === 1 ? 'question' : 'questions'}`;

  return (
    <Dialog
      title="Import questions"
      size="large"
      onClose={onClose}
      initialFocus={tab === 'paste' ? 'textarea' : undefined}
      tabs={
        <div className="pq-tabs" role="tablist" aria-label="Import source">
          {(['paste', 'file'] as const).map((id) => (
            <button
              key={id}
              type="button"
              role="tab"
              id={`pq-tab-${id}`}
              aria-selected={tab === id}
              aria-controls={`pq-panel-${id}`}
              tabIndex={tab === id ? 0 : -1}
              className="pq-tab"
              onClick={() => setTab(id)}
              onKeyDown={(event) => {
                if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
                  event.preventDefault();
                  const next = id === 'paste' ? 'file' : 'paste';
                  setTab(next);
                  requestAnimationFrame(() => document.getElementById(`pq-tab-${next}`)?.focus());
                }
              }}
            >
              {id === 'paste' ? 'Paste' : 'File'}
            </button>
          ))}
        </div>
      }
      footer={
        <>
          <button type="button" className="pq-button pq-button-quiet" onClick={onClose}>Cancel</button>
          <button type="button" className="pq-button pq-button-primary" aria-disabled={count === 0 || undefined} onClick={() => count > 0 && onImport(active!.questions)}>
            {importLabel}
          </button>
        </>
      }
    >
      {tab === 'paste' ? (
        <div className="pq-import-grid" role="tabpanel" id="pq-panel-paste" aria-labelledby="pq-tab-paste">
          <div className="pq-import-paste">
            <label htmlFor="pq-paste" className="pq-label">Paste your questions</label>
            <textarea id="pq-paste" className="pq-input pq-textarea pq-textarea-paste" value={paste} onChange={(event) => setPaste(event.target.value)} />
          </div>
          {active ? <Preview result={active} /> : null}
        </div>
      ) : (
        <div className="pq-import-file" role="tabpanel" id="pq-panel-file" aria-labelledby="pq-tab-file">
          {loaded ? (
            <>
              <p className="pq-file-name"><Icon name="file" />{loaded.name}</p>
              <Preview result={loaded.result} listRef={previewList} />
            </>
          ) : (
            <div className="pq-drop" data-over={over ? '' : undefined} onDragOver={(event) => { event.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={onDrop}>
              <span className="pq-drop-icon"><Icon name="upload" size={36} /></span>
              <p className="pq-drop-title"><span className="pq-drop-desktop">Drop a file here</span><span className="pq-drop-phone">Choose a file</span></p>
              <div className="pq-drop-actions">
                <button ref={chooseButton} type="button" className="pq-button pq-button-quiet" aria-describedby={fileError ? 'pq-file-error' : undefined} onClick={() => input.current?.click()}>
                  <Icon name="file" />
                  Choose file
                </button>
                <button type="button" className="pq-link-button" onClick={downloadTemplate}>
                  <Icon name="download" size={18} />
                  Download template
                </button>
              </div>
              <ul className="pq-types">
                {['.csv', '.tsv', '.txt'].map((type) => <li key={type} className="pq-type">{type}</li>)}
              </ul>
            </div>
          )}
          {fileError ? <p id="pq-file-error" className="pq-error" role="alert">{fileError}</p> : null}
          {loaded ? (
            <button type="button" className="pq-link-button pq-link-start" onClick={() => { refocusChoose.current = true; setLoaded(null); setFileError(''); }}>Choose another file</button>
          ) : null}
          <input ref={input} type="file" className="pq-file" accept=".csv,.tsv,.txt,text/csv,text/plain" tabIndex={-1} aria-label="Choose a file to import" onChange={(event) => { read(event.target.files?.[0]); event.target.value = ''; }} />
        </div>
      )}
    </Dialog>
  );
}
