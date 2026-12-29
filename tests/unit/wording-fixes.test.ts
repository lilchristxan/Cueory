import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (rel: string) => readFileSync(join(process.cwd(), rel), 'utf-8');

const WRONG_TYPE = 'Choose a PNG, JPEG, WebP or GIF picture.';
const CANNOT_OPEN = 'That picture could not be opened.';

describe('US wording and unified picture error messages (Worker 4, #1700)', () => {
  it('uses "Practice"/"practiced" instead of "Practise"/"practised" in student-visible text', () => {
    const fillInPractice = read('src/islands/fillin/Practice.tsx');
    expect(fillInPractice).not.toMatch(/Practise/);
    expect(fillInPractice).toContain('Practice again');
    expect(fillInPractice).toContain('aria-label="Practice"');
    expect(fillInPractice).toContain('<h1 className="sr-only">Practice</h1>');

    const fillInPage = read('src/pages/fill-in.astro');
    expect(fillInPage).toContain('practice them and print a worksheet.');

    const anatomyRecall = read('src/islands/AnatomyTextRecall.tsx');
    expect(anatomyRecall).toContain('Practice matching a source ID to its official name.');

    const modulePreview = read('src/islands/adaptive-learning/module-path-preview.ts');
    expect(modulePreview).toContain("'You have not practiced this yet.'");
  });

  it('uses "Color"/"colors" instead of "Colour"/"colours" in student-visible text without renaming code identifiers', () => {
    const diagramEditor = read('src/islands/DiagramEditor.tsx');
    expect(diagramEditor).toContain("label: 'Color'");
    expect(diagramEditor).not.toContain("label: 'Colour'");

    const boardText = read('src/islands/BoardText.tsx');
    expect(boardText).toContain('aria-label="Highlight colors"');
    expect(boardText).toContain('label="Text color"');
    expect(boardText).toContain('aria-label="Text colors"');

    const gameHelp = read('src/islands/gamehelpcontent.ts');
    expect(gameHelp).toContain('same colors.');
    expect(gameHelp).toContain('forced colors on your device');

    const vialoSticker = read('src/islands/vialosticker.ts');
    expect(vialoSticker).toContain('by color,');

    const crmView = read('src/islands/crm/view.ts');
    expect(crmView).toContain('never color alone.');
  });

  it('uses one sentence everywhere for wrong picture type and one for a picture that cannot be opened', () => {
    for (const rel of [
      'src/study-set/embed-picture.ts',
      'src/islands/notebook/NotebookEditor.tsx',
      'src/islands/labelit/LabelItApp.tsx',
    ]) {
      expect(read(rel), rel).toContain(WRONG_TYPE);
    }

    const pqBuilder = read('src/islands/practicequiz/Builder.tsx');
    expect(pqBuilder).not.toContain('Use a PNG, JPEG, WebP or GIF picture.');
    expect(pqBuilder).not.toContain('That picture could not be read.');
    // The quiz shows embed-picture.ts's own messages.
    expect(pqBuilder).toContain('setImageError(result.message)');
    expect(pqBuilder).toContain(CANNOT_OPEN);

    const labelIt = read('src/islands/labelit/LabelItApp.tsx');
    expect(labelIt).toContain(CANNOT_OPEN);
    expect(labelIt).not.toContain('Choose a PNG, JPEG, WebP or GIF picture under 10 MB.');

    expect(read('src/study-set/embed-picture.ts')).toContain(CANNOT_OPEN);
  });
});
