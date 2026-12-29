import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

describe('Notebook Escape closes one thing at a time (Worker 6)', () => {
  it('handles Escape in document capture phase (even when focus is inside the dialog) like practicequiz/Dialog.tsx', () => {
    const focusSrc = readFileSync(join(process.cwd(), 'src/islands/notebook/focus.ts'), 'utf8');
    // Previously focus.ts skipped when focus was inside the dialog (`dialog.current.contains(document.activeElement)`),
    // leaving Escape to React bubble `onKeyDown` handlers that omitted `event.preventDefault()`, so `glovenote.ts`
    // also closed the break note on the same Escape key press.
    expect(focusSrc).not.toMatch(/if\s*\(\s*!dialog\.current\s*\|\|\s*dialog\.current\.contains\(document\.activeElement\)\s*\)\s*return;/);
    expect(focusSrc).toContain("document.querySelector('dialog[open]')");
    expect(focusSrc).toContain("closest('[data-glove-note]')");
    expect(focusSrc).toContain('event.preventDefault()');
    expect(focusSrc).toContain('event.stopPropagation()');
  });

  it('removes duplicate bubble onKeyDown Escape handlers from SaveFailedDialog.tsx and NotebookApp.tsx Trash confirm dialog', () => {
    const saveFailedSrc = readFileSync(join(process.cwd(), 'src/islands/notebook/SaveFailedDialog.tsx'), 'utf8');
    const notebookSrc = readFileSync(join(process.cwd(), 'src/islands/notebook/NotebookApp.tsx'), 'utf8');

    // SaveFailedDialog delegates Escape and Tab to useLostDialogKeys (capture phase on document), with no bubble onKeyDown.
    expect(saveFailedSrc).toContain('useLostDialogKeys(true, root, onKeepEditing)');
    expect(saveFailedSrc).not.toMatch(/onKeyDown=\{\(event\)\s*=>\s*\{\s*if\s*\(event\.key === 'Escape'\)/);

    // NotebookApp Trash confirm dialog delegates Escape and Tab to useLostDialogKeys, with no bubble onKeyDown.
    expect(notebookSrc).toContain('useLostDialogKeys(confirming, dialog, close)');
    const trashSection = notebookSrc.slice(notebookSrc.indexOf('role="dialog"'));
    expect(trashSection).not.toMatch(/onKeyDown=\{\(event\)\s*=>\s*\{\s*if\s*\(event\.key === 'Escape'\)/);
  });
});
