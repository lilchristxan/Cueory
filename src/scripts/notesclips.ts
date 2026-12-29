import { cleanText, isClippableImage, type Clip } from '../islands/notebook/clips';

/**
 * "Save to notes" on study pages (signed-in students only; notesdock.ts starts this): the right-click menu, the way to it
 * from the keyboard (the context-menu key or Shift+F10), and a button beside selected text. Plain DOM; the Notebook is loaded
 * only after a student picks "Save to notes". Shift + right-click keeps the browser's own menu.
 */
const skip = 'input, textarea, select, [contenteditable="true"], .notes-menu, .notes-selbtn, #notes-panel';

interface Spot {
  x: number;
  y: number;
}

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

function place(el: HTMLElement, spot: Spot): void {
  const maxX = window.innerWidth - el.offsetWidth - 8;
  const maxY = window.innerHeight - el.offsetHeight - 8;
  el.style.setProperty('--notes-x', `${Math.max(8, Math.min(spot.x, maxX))}px`);
  el.style.setProperty('--notes-y', `${Math.max(8, Math.min(spot.y, maxY))}px`);
}

export function startNotesClips(onSave: (clip: Clip, path: string) => void): void {
  const wide = window.matchMedia('(min-width: 48rem)');
  let menu: HTMLElement | null = null;
  let selbtn: HTMLButtonElement | null = null;
  let returnTo: HTMLElement | null = null;
  let stop: (() => void) | null = null;

  const closeMenu = (restore: boolean) => {
    menu?.remove();
    menu = null;
    stop?.();
    stop = null;
    if (restore) returnTo?.focus();
  };

  const item = (label: string, run: () => void): HTMLButtonElement => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'notes-menu-item';
    button.setAttribute('role', 'menuitem');
    button.textContent = label;
    button.addEventListener('click', run);
    return button;
  };

  const openMenu = (clip: Clip, spot: Spot) => {
    closeMenu(false);
    hideButton();
    const el = document.createElement('div');
    el.className = 'notes-menu';
    el.setAttribute('role', 'menu');
    el.setAttribute('aria-label', 'Save to notes');
    el.append(item('Save to notes', () => { closeMenu(false); onSave(clip, window.location.pathname); }));
    if (clip.kind === 'text') {
      const text = clip.text;
      el.append(item('Copy', () => { closeMenu(true); void navigator.clipboard?.writeText(text).catch(() => undefined); }));
    }
    const hint = document.createElement('p');
    hint.className = 'notes-menu-hint';
    hint.textContent = 'Shift + right-click: browser menu';
    el.append(hint);
    document.body.append(el);
    menu = el;
    place(el, spot);
    const items = Array.from(el.querySelectorAll<HTMLElement>('[role="menuitem"]'));
    items[0]?.focus();
    el.addEventListener('keydown', (event) => {
      const index = items.indexOf(document.activeElement as HTMLElement);
      if (event.key === 'Escape') {
        event.preventDefault();
        closeMenu(true);
      } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        const step = event.key === 'ArrowDown' ? 1 : -1;
        items[(index + step + items.length) % items.length]?.focus();
      } else if (event.key === 'Tab') {
        closeMenu(false);
      }
    });
    const outside = (event: Event) => {
      if (!el.contains(event.target as Node)) closeMenu(false);
    };
    const away = () => closeMenu(false);
    document.addEventListener('pointerdown', outside, true);
    window.addEventListener('scroll', away, true);
    window.addEventListener('resize', away);
    stop = () => {
      document.removeEventListener('pointerdown', outside, true);
      window.removeEventListener('scroll', away, true);
      window.removeEventListener('resize', away);
    };
  };

  function hideButton() {
    selbtn?.remove();
    selbtn = null;
  }

  document.addEventListener('contextmenu', (event) => {
    if (!wide.matches) return;
    // Shift + right-click keeps the browser's menu. The context-menu key and Shift+F10 arrive with button 0.
    if (event.shiftKey && event.button === 2) return;
    const target = event.target instanceof Element ? event.target : null;
    if (target?.closest(skip)) return;
    const clip = clipFor(target);
    if (!clip) return;
    event.preventDefault();
    const keyboard = event.button !== 2 || (event.clientX === 0 && event.clientY === 0);
    const box = target?.getBoundingClientRect();
    const spot = keyboard ? selectionSpot() ?? { x: box?.left ?? 16, y: box?.bottom ?? 16 } : { x: event.clientX, y: event.clientY };
    returnTo = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    openMenu(clip, spot);
  });

  let frame = 0;
  document.addEventListener('selectionchange', () => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => {
      const text = wide.matches && !menu ? selectedText() : '';
      const spot = text ? selectionSpot() : null;
      if (!text || !spot) return hideButton();
      hideButton();
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'notes-selbtn';
      button.textContent = 'Save to notes';
      button.addEventListener('mousedown', (event) => event.preventDefault());
      const clip: Clip = { kind: 'text', text, sourceTitle: sourceTitle(), sourcePath: window.location.pathname };
      button.addEventListener('click', () => { hideButton(); onSave(clip, window.location.pathname); });
      document.body.append(button);
      selbtn = button;
      place(button, { x: spot.x, y: spot.y + 6 });
    });
  });
}
