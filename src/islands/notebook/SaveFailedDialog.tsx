import '../../styles/notebook-autosave.css';
import { useEffect, useRef } from 'react';
import type { OutageReason } from './autosave';

interface Props {
  reason: OutageReason;
  onDownload: () => void;
  onKeepEditing: () => void;
}

/**
 * Shown once per outage when notes cannot be saved. A small dialog over a dimmed page: focus stays inside it, Escape is
 * "Keep editing", and focus goes back to where it was (the page being written) when it closes. A click on the dimmed page or
 * on the dialog's text leaves focus nowhere, so those two keys are also heard on the document until focus is back inside.
 */
export function SaveFailedDialog({ reason, onDownload, onKeepEditing }: Props) {
  const root = useRef<HTMLDivElement>(null);
  const keep = useRef(onKeepEditing);
  keep.current = onKeepEditing;
  useEffect(() => {
    const before = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    root.current?.querySelector<HTMLElement>('button')?.focus();
    const lost = (event: KeyboardEvent) => {
      if (root.current?.contains(document.activeElement)) return;
      if (event.key === 'Escape') keep.current();
      if (event.key !== 'Tab') return;
      event.preventDefault();
      [...(root.current?.querySelectorAll<HTMLElement>('button') ?? [])].at(event.shiftKey ? -1 : 0)?.focus();
    };
    document.addEventListener('keydown', lost);
    return () => {
      document.removeEventListener('keydown', lost);
      if (before && before.isConnected) before.focus();
    };
  }, []);
  return (
    <>
      <div className="nb-scrim" aria-hidden="true" />
      <div
        ref={root}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="nb-save-failed-title"
        aria-describedby="nb-save-failed-reason"
        className="nb-save-dialog"
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            event.stopPropagation();
            onKeepEditing();
            return;
          }
          if (event.key !== 'Tab') return;
          const focusable = Array.from(root.current?.querySelectorAll<HTMLElement>('button:not([disabled])') ?? []);
          const first = focusable[0];
          const last = focusable.at(-1);
          if (event.shiftKey && document.activeElement === first) {
            event.preventDefault();
            last?.focus();
          } else if (!event.shiftKey && document.activeElement === last) {
            event.preventDefault();
            first?.focus();
          }
        }}
      >
        <h2 id="nb-save-failed-title" className="nb-save-dialog-title">Couldn't save your notes</h2>
        <p id="nb-save-failed-reason" className="nb-save-dialog-reason">{reason === 'offline' ? "You're offline." : 'Something went wrong.'}</p>
        <div className="nb-save-dialog-actions">
          <button type="button" className="nb-button" onClick={onDownload}>Download a copy</button>
          <button type="button" className="nb-button nb-button-quiet" onClick={onKeepEditing}>Keep editing</button>
        </div>
      </div>
    </>
  );
}
