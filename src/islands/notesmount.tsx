import { createRoot } from 'react-dom/client';
import type { NotesHost } from '../scripts/notesdock';
import NotesPanel from './NotesPanel';

/** Renders the panel's contents into the shell and re-renders whenever the width changes. */
export function mountNotes(host: NotesHost): void {
  const root = createRoot(host.panel);
  const draw = () =>
    root.render(<NotesPanel width={host.getWidth()} viewport={window.innerWidth} signInHref={host.panel.dataset.signIn ?? '/'} onWidth={host.setWidth} onClose={host.close} clip={host.getClip()} onClipDone={host.clearClip} />);
  host.onWidth(draw);
  draw();
}
