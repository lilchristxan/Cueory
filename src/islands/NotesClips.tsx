import { useCallback, useEffect, useRef, useState } from 'react';
import { cleanText, isClippableImage, type Clip } from './notebook/clips';

interface Props {
  /** Called when the student picks "Save to notes". */
  onSave: (clip: Clip, path: string) => void;
}

interface Spot {
  x: number;
  y: number;
}

const skip = 'input, textarea, select, [contenteditable="true"], .notes-menu, .notes-selbtn, #notes-panel';

function sourceTitle(): string {
  return document.title.replace(/\s*·\s*cueory\s*$/i, '').trim() || window.location.pathname;
}

function inMain(node: Node | null): boolean {
  const el = node instanceof Element ? node : node?.parentElement ?? null;
  return Boolean(el?.closest('main')) && !el?.closest(skip);
}

function selectedText(): string {
  const selection = window.getSelection();
  if (!selection || selection.isCollapsed || !inMain(selection.anchorNode) || !inMain(selection.focusNode)) return '';
  return cleanText(selection.toString());
}

/** What a right-click (or the context-menu key) on this target would save: the selected text, else a picture. */
function clipFor(target: Element | null): Clip | null {
  const base = { sourceTitle: sourceTitle(), sourcePath: window.location.pathname };
  const text = selectedText();
  if (text) return { kind: 'text', text, ...base };
  const img = target?.closest('img');
  if (img && inMain(img) && isClippableImage(img.currentSrc || img.src, window.location.origin)) {
    return { kind: 'image', src: new URL(img.currentSrc || img.src).pathname, alt: img.alt, ...base };
  }
  return null;
}

function selectionSpot(): Spot | null {
  const selection = window.getSelection();
  if (!selection || selection.rangeCount === 0) return null;
  const rect = selection.getRangeAt(0).getBoundingClientRect();
  return rect.width === 0 && rect.height === 0 ? null : { x: rect.right, y: rect.bottom };
}

function place(el: HTMLElement | null, spot: Spot) {
  if (!el) return;
  const maxX = window.innerWidth - el.offsetWidth - 8;
  const maxY = window.innerHeight - el.offsetHeight - 8;
  el.style.setProperty('--notes-x', `${Math.max(8, Math.min(spot.x, maxX))}px`);
  el.style.setProperty('--notes-y', `${Math.max(8, Math.min(spot.y, maxY))}px`);
}

/** The right-click menu, the keyboard route to it, and the button that appears beside selected text. */
export function NotesClips({ onSave }: Props) {
  const [menu, setMenu] = useState<{ clip: Clip; spot: Spot } | null>(null);
  const [button, setButton] = useState<{ clip: Clip; spot: Spot } | null>(null);
  const menuEl = useRef<HTMLDivElement>(null);
  const buttonEl = useRef<HTMLButtonElement>(null);
  const returnTo = useRef<HTMLElement | null>(null);

  const close = useCallback((restore: boolean) => {
    setMenu(null);
    if (restore) returnTo.current?.focus();
  }, []);

  useEffect(() => {
    const onContext = (event: MouseEvent) => {
      // Shift + right-click keeps the browser's own menu. The context-menu key and Shift+F10 arrive with button 0.
      if (event.shiftKey && event.button === 2) return;
      const target = event.target instanceof Element ? event.target : null;
      if (target?.closest(skip)) return;
      const clip = clipFor(target);
      if (!clip) return;
      event.preventDefault();
      const keyboard = event.button !== 2 || (event.clientX === 0 && event.clientY === 0);
      const spot = keyboard ? selectionSpot() ?? (target ? { x: target.getBoundingClientRect().left, y: target.getBoundingClientRect().bottom } : { x: 16, y: 16 }) : { x: event.clientX, y: event.clientY };
      returnTo.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      setMenu({ clip, spot });
    };
    document.addEventListener('contextmenu', onContext);
    return () => document.removeEventListener('contextmenu', onContext);
  }, []);

  // The selection button follows the selected text.
  useEffect(() => {
    let frame = 0;
    const update = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const text = selectedText();
        const spot = text ? selectionSpot() : null;
        if (!text || !spot) return setButton(null);
        setButton({ clip: { kind: 'text', text, sourceTitle: sourceTitle(), sourcePath: window.location.pathname }, spot });
      });
    };
    document.addEventListener('selectionchange', update);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener('selectionchange', update);
    };
  }, []);

  useEffect(() => {
    if (button) place(buttonEl.current, { x: button.spot.x, y: button.spot.y + 6 });
  }, [button]);

  useEffect(() => {
    if (!menu) return;
    place(menuEl.current, menu.spot);
    menuEl.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
    const outside = (event: Event) => {
      if (!menuEl.current?.contains(event.target as Node)) close(false);
    };
    const away = () => close(false);
    document.addEventListener('pointerdown', outside, true);
    window.addEventListener('scroll', away, true);
    window.addEventListener('resize', away);
    return () => {
      document.removeEventListener('pointerdown', outside, true);
      window.removeEventListener('scroll', away, true);
      window.removeEventListener('resize', away);
    };
  }, [menu, close]);

  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      // Clipboard blocked: nothing to do, the text is still selected on the page.
    }
  };

  const save = (clip: Clip) => {
    setMenu(null);
    setButton(null);
    onSave(clip, window.location.pathname);
  };

  return (
    <>
      {button && !menu ? (
        <button
          ref={buttonEl}
          type="button"
          className="notes-selbtn"
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => save(button.clip)}
        >
          Save to notes
        </button>
      ) : null}
      {menu ? (
        <div
          ref={menuEl}
          className="notes-menu"
          role="menu"
          aria-label="Save to notes"
          onKeyDown={(event) => {
            const items = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('[role="menuitem"]'));
            const index = items.indexOf(document.activeElement as HTMLElement);
            if (event.key === 'Escape') {
              event.preventDefault();
              close(true);
            } else if (event.key === 'ArrowDown') {
              event.preventDefault();
              items[(index + 1) % items.length]?.focus();
            } else if (event.key === 'ArrowUp') {
              event.preventDefault();
              items[(index - 1 + items.length) % items.length]?.focus();
            } else if (event.key === 'Tab') {
              close(false);
            }
          }}
        >
          <button type="button" role="menuitem" className="notes-menu-item" onClick={() => save(menu.clip)}>Save to notes</button>
          {menu.clip.kind === 'text' ? (
            <button type="button" role="menuitem" className="notes-menu-item" onClick={() => { const text = (menu.clip as { text: string }).text; close(true); void copy(text); }}>Copy</button>
          ) : null}
          <p className="notes-menu-hint">Shift + right-click: browser menu</p>
        </div>
      ) : null}
    </>
  );
}
