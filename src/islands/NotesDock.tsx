import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { NotesClips } from './NotesClips';
import type { Clip } from './notebook/clips';
import { Icon } from './notebook/icons';
import { clampWidth, defaultWidth } from './notebook/panelmath';

const NotesPanel = lazy(() => import('./NotesPanel'));

interface Props {
  signInHref: string;
}

/** Where the button goes: the end of the page's study bar (before its close button) when it has one. */
function findSlot(): HTMLElement | null {
  const bar = document.querySelector<HTMLElement>('[data-study-bar]');
  if (!bar) return null;
  const slot = document.createElement('span');
  slot.className = 'notes-slot';
  slot.dataset.notesSlot = '';
  const last = bar.lastElementChild;
  if (last instanceof HTMLElement && last.tagName === 'DIV') last.prepend(slot);
  else bar.append(slot);
  return slot;
}

/**
 * The Notes button for study pages and the docked panel it opens (tablet and up). The Notebook inside loads only after the
 * first open, and stays mounted afterwards so a signed-out student's session notes survive closing the panel.
 */
export default function NotesDock({ signInHref }: Props) {
  const [open, setOpen] = useState(false);
  const [everOpened, setEverOpened] = useState(false);
  const [width, setWidth] = useState(0);
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  const [fallback, setFallback] = useState(false);
  const [clip, setClip] = useState<{ clip: Clip; path: string } | null>(null);
  const panel = useRef<HTMLElement>(null);
  const button = useRef<HTMLButtonElement>(null);

  useLayoutEffect(() => {
    const found = findSlot();
    setSlot(found);
    setFallback(!found);
    return () => found?.remove();
  }, []);

  const apply = useCallback((next: number) => {
    setWidth(next);
    document.documentElement.style.setProperty('--notes-width', `${next}px`);
  }, []);

  useEffect(() => {
    if (!open) {
      delete document.documentElement.dataset.notes;
      return;
    }
    document.documentElement.dataset.notes = 'open';
    return () => {
      delete document.documentElement.dataset.notes;
    };
  }, [open]);

  // Keep the width inside the limits when the window changes size.
  useEffect(() => {
    if (!open) return;
    const onResize = () => apply(clampWidth(width || defaultWidth(window.innerWidth), window.innerWidth));
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [open, width, apply]);

  const show = () => {
    apply(width ? clampWidth(width, window.innerWidth) : defaultWidth(window.innerWidth));
    setEverOpened(true);
    setOpen(true);
  };
  const close = () => {
    setOpen(false);
    button.current?.focus();
  };

  useEffect(() => {
    if (open && !clip) panel.current?.focus();
  }, [open, clip]);

  const trigger = (
    <button
      ref={button}
      type="button"
      className="notes-button"
      aria-label="Notes"
      aria-expanded={open}
      aria-controls="notes-panel"
      onClick={() => (open ? close() : show())}
    >
      <Icon name="notebook" />
    </button>
  );

  return (
    <>
      <NotesClips onSave={(next, path) => { setClip({ clip: next, path }); if (!open) show(); }} />
      {slot ? createPortal(trigger, slot) : fallback ? <div className="notes-fab">{trigger}</div> : null}
      <aside id="notes-panel" ref={panel} className="notes-panel" aria-label="Notes" tabIndex={-1} hidden={!open}>
        {everOpened ? (
          <Suspense fallback={null}>
            <NotesPanel width={width} viewport={typeof window === 'undefined' ? 0 : window.innerWidth} signInHref={signInHref} onWidth={apply} onClose={close} clip={clip} onClipDone={() => setClip(null)} />
          </Suspense>
        ) : null}
      </aside>
    </>
  );
}
