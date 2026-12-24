import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';

const read = (rel: string) => readFileSync(join(process.cwd(), rel), 'utf8');

describe('Escape closes one thing at a time across all study tools (Batch 3 Worker 6)', () => {
  it('shared escapeoverlay helper yields to a break note or open native dialog and otherwise claims Escape', async () => {
    const mod = await import('../../src/islands/escapeoverlay');
    const { hasOverlayOnTop, claimEscape } = mod;

    const makeEvent = (key: string) => ({
      key,
      preventDefault: vi.fn(),
      stopPropagation: vi.fn(),
    });

    // Nothing on top: claims Escape and calls both preventDefault and stopPropagation.
    const clearDoc = { querySelector: () => null, activeElement: null };
    expect(hasOverlayOnTop(clearDoc)).toBe(false);
    const escClear = makeEvent('Escape');
    expect(claimEscape(escClear, clearDoc)).toBe(true);
    expect(escClear.preventDefault).toHaveBeenCalledTimes(1);
    expect(escClear.stopPropagation).toHaveBeenCalledTimes(1);

    // Non-Escape key: ignored.
    const enterKey = makeEvent('Enter');
    expect(claimEscape(enterKey, clearDoc)).toBe(false);
    expect(enterKey.preventDefault).not.toHaveBeenCalled();

    // Focus is in the break note: yields so only the note closes.
    const gloveDoc = {
      querySelector: () => null,
      activeElement: { closest: (sel: string) => (sel === '[data-glove-note]' ? ({} as Element) : null) } as unknown as Element,
    };
    expect(hasOverlayOnTop(gloveDoc)).toBe(true);
    const escGlove = makeEvent('Escape');
    expect(claimEscape(escGlove, gloveDoc)).toBe(false);
    expect(escGlove.preventDefault).not.toHaveBeenCalled();
    expect(escGlove.stopPropagation).not.toHaveBeenCalled();

    // Native break window (dialog[open]) on top: yields so only that dialog closes.
    const dialogDoc = {
      querySelector: (sel: string) => (sel === 'dialog[open]' ? ({} as Element) : null),
      activeElement: null,
    };
    expect(hasOverlayOnTop(dialogDoc)).toBe(true);
    const escDialog = makeEvent('Escape');
    expect(claimEscape(escDialog, dialogDoc)).toBe(false);
    expect(escDialog.preventDefault).not.toHaveBeenCalled();
    expect(escDialog.stopPropagation).not.toHaveBeenCalled();
  });

  it('wires the shared Escape guard into flashcards, notebook sheet & drawer, Label it, fill-in, and DiagramEditor', () => {
    // 1. Flashcards modal dialog hook
    const flashcardsDialog = read('src/islands/flashcards/useDialog.ts');
    expect(flashcardsDialog).toContain('hasOverlayOnTop');
    expect(flashcardsDialog).toContain('claimEscape');

    // 2. Notebook phone sheet & undocked sidebar drawer
    const nbSheet = read('src/islands/notebook/Sheet.tsx');
    expect(nbSheet).toContain('useLostDialogKeys');
    expect(nbSheet).not.toMatch(/if\s*\(event\.key === 'Escape'\)\s*\{\s*event\.stopPropagation\(\);/);

    const nbApp = read('src/islands/notebook/NotebookApp.tsx');
    expect(nbApp).toContain('claimEscape');

    // 3. Label it settings popover & text box
    const labelItApp = read('src/islands/labelit/LabelItApp.tsx');
    expect(labelItApp).toContain('claimEscape');
    const labelItEditor = read('src/islands/labelit/Editor.tsx');
    expect(labelItEditor).toContain('claimEscape');

    // 4. Fill-in modal dialog hook
    const fillInDialog = read('src/islands/fillin/dialog.ts');
    expect(fillInDialog).toContain('hasOverlayOnTop');
    expect(fillInDialog).toContain('claimEscape');

    // 5. DiagramEditor sheets / chooser Escape lines
    const diagramEditor = read('src/islands/DiagramEditor.tsx');
    expect(diagramEditor).toContain('claimEscape');
  });
});
