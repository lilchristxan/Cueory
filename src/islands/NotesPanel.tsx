import { useEffect, useRef } from 'react';
import { ClipPicker } from './notebook/ClipPicker';
import { insertClip, type Clip } from './notebook/clips';
import NotebookApp from './notebook/NotebookApp';
import { Icon } from './notebook/icons';
import { percent, limits, widthFromKey, widthFromPointer } from './notebook/panelmath';
import '../styles/notebook.css';
import '../styles/notes-panel.css';

const clipTools = { ClipPicker, insertClip };

interface Props {
  width: number;
  viewport: number;
  signInHref: string;
  onWidth: (width: number) => void;
  onClose: () => void;
  clip: { clip: Clip; path: string } | null;
  onClipDone: () => void;
}

/** The panel's contents: the resize handle, the close button and the Notebook in compact mode. */
export default function NotesPanel({ width, viewport, signInHref, onWidth, onClose, clip, onClipDone }: Props) {
  const dragging = useRef(false);
  const handle = useRef<HTMLDivElement>(null);
  const { min, max } = limits(viewport);

  useEffect(() => {
    handle.current?.toggleAttribute('data-dragging', false);
  }, []);

  return (
    <>
      <div
        ref={handle}
        className="notes-handle"
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize notes"
        aria-valuemin={percent(min, viewport)}
        aria-valuemax={percent(max, viewport)}
        aria-valuenow={percent(width, viewport)}
        aria-valuetext={`${percent(width, viewport)} percent of the page`}
        tabIndex={0}
        onPointerDown={(event) => {
          dragging.current = true;
          event.currentTarget.setPointerCapture(event.pointerId);
          event.currentTarget.toggleAttribute('data-dragging', true);
        }}
        onPointerMove={(event) => {
          if (dragging.current) onWidth(widthFromPointer(event.clientX, window.innerWidth));
        }}
        onPointerUp={(event) => {
          dragging.current = false;
          event.currentTarget.toggleAttribute('data-dragging', false);
        }}
        onPointerCancel={(event) => {
          dragging.current = false;
          event.currentTarget.toggleAttribute('data-dragging', false);
        }}
        onKeyDown={(event) => {
          const next = widthFromKey(event.key, width, window.innerWidth);
          if (next === null) return;
          event.preventDefault();
          onWidth(next);
        }}
      />
      <button type="button" className="nb-icon-button notes-close" aria-label="Close notes" onClick={onClose}>
        <Icon name="close" />
      </button>
      <div className="notes-panel-body">
        <NotebookApp compact signInHref={signInHref} previewAllowed={false} clip={clip} clipTools={clipTools} onClipDone={onClipDone} />
      </div>
    </>
  );
}
