import '../../styles/notebook-autosave.css';
import { useEffect, useRef } from 'react';
import type { OutageReason } from './autosave';
import { backupForDownload } from './backup';
import { useLostDialogKeys } from './focus';

interface Props {
  reason: OutageReason;
  /** Given what makes the backup file, which downloads with this pop-up. */
  onDownload: (backup: typeof backupForDownload) => void;
  onKeepEditing: () => void;
}

/**
 * Shown once per outage when notes cannot be saved. A small dialog over a dimmed page: focus stays inside it, Escape is
 * "Keep editing", and focus goes back to where it was (the page being written) when it closes.
 */
export function SaveFailedDialog({ reason, onDownload, onKeepEditing }: Props) {
  const root = useRef<HTMLDivElement>(null);
  useLostDialogKeys(true, root, onKeepEditing);
  useEffect(() => {
    const before = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    root.current?.querySelector<HTMLElement>('button')?.focus();
    return () => {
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
          <button type="button" className="nb-button" onClick={() => onDownload(backupForDownload)}>Download a copy</button>
          <button type="button" className="nb-button nb-button-quiet" onClick={onKeepEditing}>Keep editing</button>
        </div>
      </div>
    </>
  );
}
