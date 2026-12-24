import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = resolve(__dirname, '../..');
const read = (file: string) => readFileSync(resolve(root, file), 'utf8');

describe('/play redesign (Task A, issue 1514)', () => {
  it('renders bare tachyyy icons without the square background <rect>', () => {
    for (const file of ['public/brand/games/tachyyy-bare-light.svg', 'public/brand/games/tachyyy-bare-dark.svg']) {
      const svg = read(file);
      expect(svg).toContain('role="img"');
      expect(svg).not.toMatch(/<rect\b[^>]*width="100"/);
    }
  });

  it('uses the Source 3 glass layout in play.astro with no gloves and no old privacy line', () => {
    const page = read('src/pages/play.astro');
    expect(page).toContain('play-shell');
    expect(page).toContain('play-orbs');
    expect(page).toContain('play-today-strip');
    expect(page).toContain('for now these are sample puzzles with everyday words.');
    expect(page).not.toContain('kept on this device, never sent to us.');
    expect(page).not.toContain('glove');
  });

  it('lays out 1 -> 2 -> 3 columns in playhub.css and defines --play-* tokens', () => {
    const css = read('src/styles/playhub.css');
    const tokens = read('src/styles/tokens.css');
    expect(css).toContain('.play-card-grid');
    expect(css).toContain('repeat(2, minmax(0, 1fr))');
    expect(css).toContain('repeat(3, minmax(0, 1fr))');
    expect(css).toContain('.play-hub-stats section');
    expect(tokens).toContain('--play-page:');
    expect(tokens).toContain('--play-body-size: 1.0625rem;');
    expect(tokens).toContain('--play-card-vialo-bg:');
    expect(tokens).toContain('--play-card-tachyyy-bg:');
  });
});
