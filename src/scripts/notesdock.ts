import type { Clip } from '../islands/notebook/clips';
import { clampWidth, defaultWidth } from '../islands/notebook/panelmath';

/**
 * The Notes button and the open/close/width state of the docked panel. Plain DOM, so study pages carry only this small
 * script; the Notebook (src/islands/notesmount.tsx) is imported the first time the panel opens.
 */
const svgNs = 'http://www.w3.org/2000/svg';

function icon(): SVGSVGElement {
  const svg = document.createElementNS(svgNs, 'svg');
  for (const [name, value] of Object.entries({ viewBox: '0 0 24 24', width: '24', height: '24', fill: 'none', stroke: 'currentColor', 'stroke-width': '2', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' })) svg.setAttribute(name, value);
  const rect = document.createElementNS(svgNs, 'rect');
  for (const [name, value] of Object.entries({ x: '5', y: '3', width: '14', height: '18', rx: '2' })) rect.setAttribute(name, value);
  const path = document.createElementNS(svgNs, 'path');
  path.setAttribute('d', 'M9 3v18M12.5 8h3.5');
  svg.append(rect, path);
  return svg;
}

/** Where the button goes: the end of the page's study bar (before its close button) when it has one, else a corner. */
function placeButton(button: HTMLButtonElement): void {
  const bar = document.querySelector<HTMLElement>('[data-study-bar]');
  if (!bar) {
    const corner = document.createElement('div');
    corner.className = 'notes-fab';
    corner.append(button);
    document.body.append(corner);
    return;
  }
  const slot = document.createElement('span');
  slot.className = 'notes-slot';
  slot.append(button);
  const last = bar.lastElementChild;
  if (last instanceof HTMLElement && last.tagName === 'DIV') last.prepend(slot);
  else bar.append(slot);
}

export interface NotesHost {
  panel: HTMLElement;
  getWidth(): number;
  setWidth(width: number): void;
  close(): void;
  onWidth(listener: () => void): void;
  /** The clip waiting in the picker, and a way to clear it once saved or cancelled. */
  getClip(): { clip: Clip; path: string } | null;
  clearClip(): void;
}

export interface NotesApi {
  /** Open the panel, load the Notebook if needed, and hand it a clip to save. */
  open(): void;
}

/**
 * Notes are for signed-in students only (Christian, 6 Dec 2026): nothing is saved without an account. The check is the
 * site's own read-only session helper, loaded on demand; signed out, the panel shell is removed and nothing else happens.
 */
export async function startNotesDock(): Promise<void> {
  const panel = document.getElementById('notes-panel');
  if (!panel || document.querySelector('.notes-button')) return;
  const signedIn = await import('../islands/supabaseclient').then((module) => module.getSessionState()).then((state) => state.signedIn, () => false);
  if (!signedIn) {
    panel.remove();
    return;
  }
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'notes-button';
  button.setAttribute('aria-label', 'Notes');
  button.setAttribute('aria-expanded', 'false');
  button.setAttribute('aria-controls', 'notes-panel');
  button.append(icon());
  placeButton(button);

  const root = document.documentElement;
  let open = false;
  let width = 0;
  let listener: (() => void) | null = null;
  let loading = false;
  let pending: { clip: Clip; path: string } | null = null;

  const setWidth = (next: number) => {
    width = clampWidth(next, window.innerWidth);
    root.style.setProperty('--notes-width', `${width}px`);
    listener?.();
  };
  const close = () => {
    open = false;
    panel.hidden = true;
    delete root.dataset.notes;
    button.setAttribute('aria-expanded', 'false');
    button.focus();
  };
  const show = () => {
    open = true;
    setWidth(width || defaultWidth(window.innerWidth));
    panel.hidden = false;
    root.dataset.notes = 'open';
    button.setAttribute('aria-expanded', 'true');
    if (!loading) {
      loading = true;
      const host: NotesHost = {
        panel, getWidth: () => width, setWidth, close, onWidth: (fn) => { listener = fn; },
        getClip: () => pending,
        clearClip: () => { pending = null; listener?.(); },
      };
      void import('../islands/notesmount').then((module) => module.mountNotes(host));
    }
    if (!pending) panel.focus();
  };
  button.addEventListener('click', () => (open ? close() : show()));
  // The right-click menu and selection button load after the page is idle; they open the panel when a clip is saved.
  const startClips = () => void import('./notesclips').then((module) => module.startNotesClips((clip, path) => {
    pending = { clip, path };
    if (open) listener?.();
    else show();
  }));
  if ('requestIdleCallback' in window) window.requestIdleCallback(startClips);
  else globalThis.setTimeout(startClips, 200);
  window.addEventListener('resize', () => {
    if (open) setWidth(width);
  });
}
