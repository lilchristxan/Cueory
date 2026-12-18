/**
 * The break-idea drum as a full-screen dialog over the current page. Loaded only when the "break idea" link is clicked
 * (dynamic import), so no page ships the drum, React's renderer or the ideas until then.
 * The native modal dialog gives Escape, the Tab trap and an inert page behind; this file adds the backdrop click,
 * the scroll lock and putting the student back exactly where they were (scroll position and focus).
 */
import { createElement } from 'react';
import { createRoot } from 'react-dom/client';
import BreakDrum from '../islands/BreakDrum.tsx';
import { parseIdeas } from '../islands/breakideas';
import data from '../../content/breaks/ideas.json';
import '../styles/break-drum.css';

let active = false;

export function openBreakOverlay(returnTo: HTMLElement | null): void {
  if (active) return;
  active = true;
  const ideas = parseIdeas({ ideas: data.ideas });
  const scrollX = window.scrollX;
  const scrollY = window.scrollY;
  const dialog = document.createElement('dialog');
  dialog.className = 'brk-overlay';
  dialog.dataset.testid = 'break-overlay';
  dialog.setAttribute('aria-labelledby', 'break-drum-heading');
  document.body.append(dialog);
  const root = createRoot(dialog);
  let finished = false;
  const finish = () => {
    if (finished) return;
    finished = true;
    root.unmount();
    dialog.remove();
    document.documentElement.classList.remove('brk-scroll-lock');
    window.scrollTo(scrollX, scrollY);
    // The glove note that held the link is gone by now, so fall back to the page itself rather than a lost focus.
    if (returnTo?.isConnected) returnTo.focus({ preventScroll: true });
    active = false;
  };
  const close = () => { if (dialog.open) dialog.close(); else finish(); };
  dialog.addEventListener('close', finish);
  dialog.addEventListener('click', event => { if (event.target === dialog) close(); });
  document.documentElement.classList.add('brk-scroll-lock');
  root.render(createElement(BreakDrum, { ideas, onClose: close }));
  dialog.showModal();
}
