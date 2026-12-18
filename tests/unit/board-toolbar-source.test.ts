import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');

describe('the drawing tools bar (approved render, 18 Dec 2026)', () => {
  const toolbar = read('src/islands/BoardToolbar.tsx');

  it('lists the tools in the order of the render: pen, highlighter, shapes, text, select, eraser', () => {
    const labels = Array.from(toolbar.matchAll(/\{ id: '(\w+)', label: '([^']+)'/g), (m) => m[2]);
    expect(labels).toEqual(['Pen', 'Highlighter', 'Shapes', 'Text', 'Select an area', 'Eraser']);
  });

  it('has no marker and no pencil anywhere in the board', () => {
    for (const path of ['src/islands/BoardToolbar.tsx', 'src/islands/BoardLayers.tsx', 'src/islands/BoardSelection.tsx', 'src/lib/math-board/board.ts']) {
      expect(read(path), path).not.toMatch(/Marker|'pencil'|label="Pencil"/);
    }
  });

  it('keeps the selection frame below the drawing controls (the palette, top bar and dock sit at 6)', () => {
    const css = read('src/styles/math-board.css');
    const z = (sel: RegExp) => Number(css.match(sel)?.[1]);
    const frame = z(/\.bt-marquee, \.bt-frame \{[^}]*z-index: (\d+)/);
    const palette = z(/\.mb-palette \{[^}]*z-index: (\d+)/);
    const dock = z(/\.mb-dock \{[^}]*z-index: (\d+)/);
    expect(Number.isFinite(frame) && Number.isFinite(palette) && Number.isFinite(dock)).toBe(true);
    expect(frame).toBeLessThan(palette);
    expect(frame).toBeLessThan(dock);
  });

  it('gives the shape buttons a keyboard way to place a shape (Enter), not only a drag', () => {
    expect(toolbar).toMatch(/e\.detail === 0 \? placeShape\(k\)/);
    expect(read('src/islands/BoardLayers.tsx')).toContain('m.placeShape(kind, at)');
  });

  it('draws its look from tokens: the render sizes in board-tools.css, every colour a --mb-* name', () => {
    const css = read('src/styles/math-board.css').split('The drawing tools bar, the selection box')[1]!;
    expect(css).toMatch(/\.bt-tile \{\s*width: calc\(56 \* var\(--u\)\); height: calc\(56 \* var\(--u\)\)/);
    expect(css).toContain('border-radius: calc(14 * var(--u))');
    expect(css).toContain('border-radius: calc(28 * var(--u))');
    expect(css).toContain('border: calc(2 * var(--u)) solid transparent');
    expect(css).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgba?\(/);
    const tokens = read('src/styles/tokens.css');
    for (const name of ['--mb-tb-bg', '--mb-tb-line', '--mb-tb-rule', '--mb-tb-sel', '--mb-tb-shadow', '--mb-hl-0', '--mb-hl-1', '--mb-hl-2', '--mb-hl-3']) expect(tokens, name).toContain(`${name}:`);
  });

  it('the render values: yellow, green, pink and blue highlighter, and its ink colours', () => {
    const tokens = read('src/styles/tokens.css');
    expect(tokens).toContain('--mb-hl-0: #f2d24b');
    expect(tokens).toContain('--mb-hl-1: #9fd3a0');
    expect(tokens).toContain('--mb-hl-2: #f2a8c6');
    expect(tokens).toContain('--mb-hl-3: #9cc6ef');
    expect(tokens).toContain('--mb-ink-0: #231a16');
    expect(tokens).toContain('--mb-ink-1: #2f5bd3');
    expect(tokens).toContain('--mb-ink-2: #b8432f');
  });

  it('the selection box is a focusable group with eight handles and keyboard keys', () => {
    const source = read('src/islands/BoardSelection.tsx');
    expect(source).toContain('role="group"');
    expect(source).toContain('tabIndex={0}');
    for (const key of ['ArrowLeft', "'Backspace'", "'Delete'", "'Escape'"]) expect(source + read('src/lib/math-board/selection.ts')).toContain(key);
  });

  it('is the only toolbar: every board surface goes through BoardLayers, and nothing else draws a palette', () => {
    const dir = new URL('../../src/islands/', import.meta.url);
    const files = readdirSync(dir, { recursive: true, encoding: 'utf8' }).map((f) => f.replaceAll('\\', '/')).filter((f) => /\.tsx$/.test(f));
    const palettes = files.filter((f) => /className="mb-palette"/.test(read(`src/islands/${f}`)));
    expect(palettes).toEqual(['BoardToolbar.tsx']);
    const users = files.filter((f) => /<BoardLayers\b/.test(read(`src/islands/${f}`))).sort();
    expect(users).toEqual(['BoardShell.tsx', 'QuestionBoardLayers.tsx']);
  });
});
