import { Icon } from './icons';
import { useModal } from './dialog';

const rows: [string, string][] = [
  ['Select the next word', 'Shift + Right arrow'],
  ['Select the previous word', 'Shift + Left arrow'],
  ['Move to another word', 'Right or Left arrow'],
  ['Make blank', 'Alt + B, or Enter'],
  ['Clear selection', 'Escape'],
  ['Edit the line', 'Enter, with nothing selected'],
  ['Remove a blank', 'Delete, on the blank'],
  ['Finish a line and start the next', 'Enter, while writing'],
];

export function ShortcutsDialog({ onClose }: { onClose: () => void }) {
  const box = useModal(true, onClose);
  return (
    <div className="fi-scrim">
      <div ref={box} className="fi-dialog fi-shortcuts" role="dialog" aria-modal="true" aria-label="Keyboard shortcuts">
        <div className="fi-popover-head">
          <h2 className="fi-dialog-title">Keyboard shortcuts</h2>
          <button type="button" className="fi-icon-button" aria-label="Close" onClick={onClose}><Icon name="close" /></button>
        </div>
        <dl className="fi-keys">
          {rows.map(([action, keys]) => (
            <div key={action} className="fi-keys-row"><dt>{action}</dt><dd>{keys}</dd></div>
          ))}
        </dl>
      </div>
    </div>
  );
}
