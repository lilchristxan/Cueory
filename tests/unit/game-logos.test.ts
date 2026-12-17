import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
// The .tsx extension is explicit: on a case-insensitive disk a bare 'PlayStatus' would resolve to playstatus.ts first.
import PlayStatus from '../../src/islands/PlayStatus.tsx';
import { crosswordGridCells, gameLogos, imageLogo, type GameLogoKey } from '../../src/config/gamelogos';
import { hubLines } from '../../src/config/homegames';

// One logo source (src/config/gamelogos.ts) feeds the home carousel and the /play hub, and must equal what the game
// pages' sidebar (src/components/GameFrame.astro) uses, so the three cannot drift. GameFrame is read, never changed.
const frame = readFileSync(new URL('../../src/components/GameFrame.astro', import.meta.url), 'utf8');
/** The text of one game's entry in GameFrame's `configs` table. */
function frameConfig(id: string): string {
  const start = frame.indexOf(`  ${id.includes('-') ? `'${id}'` : id}: {\n    id: '${id}'`);
  if (start === -1) throw new Error(`GameFrame has no ${id} config`);
  const end = frame.indexOf('\n  },', start);
  return frame.slice(start, end);
}
const frameValue = (config: string, key: string) => config.match(new RegExp(`${key}: '([^']+)'`))?.[1];

const tokens = readFileSync(new URL('../../src/styles/tokens.css', import.meta.url), 'utf8');
const globalCss = readFileSync(new URL('../../src/styles/global.css', import.meta.url), 'utf8');

// The verify script builds dist/ before unit tests, so the carousel side is read from the real built home page.
const home = readFileSync(new URL('../../dist/index.html', import.meta.url), 'utf8');

/** carousel card id (data-game-card) and hub art key, per game, in the carousel's order. */
const games: ReadonlyArray<{ card: string; art: GameLogoKey; id: string }> = [
  { card: 'vialo', art: 'vialo', id: 'vialo' },
  { card: 'tachyyy', art: 'tachyyy', id: 'tachyyy' },
  { card: 'piccline', art: 'piccline', id: 'suture' },
  { card: 'crossword', art: 'crossword', id: 'cueword' },
  { card: 'sudoku', art: 'sudoku', id: 'triage' },
  { card: 'hello cards', art: 'helloCards', id: 'hello-cards' },
];

function cardMarkup(card: string): string {
  const match = home.match(new RegExp(`<a\\b[^>]*data-game-card="${card}"[^>]*>[\\s\\S]*?</a>`));
  if (!match) throw new Error(`the built home page has no ${card} card`);
  return match[0];
}
const srcs = (markup: string) => [...markup.matchAll(/<img\b[^>]*\bsrc="([^"]+)"/g)].map((m) => m[1]!);

const hub = renderToStaticMarkup(
  createElement(PlayStatus, {
    games: games.map(({ art, id }) => ({
      id: id as 'vialo',
      testId: id,
      name: id,
      line: hubLines.vialo,
      href: `/play/${id}`,
      open: true,
      art,
    })),
  }),
);
function rowMarkup(id: string): string {
  const start = hub.indexOf(`data-testid="play-status-${id}"`);
  const next = hub.indexOf('data-testid="play-status-', start + 1);
  return hub.slice(start, next === -1 ? undefined : next);
}

describe('the /play hub rows draw the same game artwork as the home page carousel', () => {
  for (const { card, art, id } of games) {
    it(`${card}: same icon and wordmark files, or the same glyph and serif name`, () => {
      const cardHtml = cardMarkup(card);
      const row = rowMarkup(id);
      const cardFiles = srcs(cardHtml);
      const rowFiles = srcs(row);
      const source = gameLogos[art];
      if (source.kind === 'image') {
        // The carousel draws its icon twice (top-left and upside down at the bottom right) and the wordmark once.
        expect(cardFiles).toEqual([source.card.icon, source.card.wordmark, source.card.icon]);
        // The hub draws the icon (one file, or Daytime then Evening; hubIcon overrides where the /play glass tile uses a bare icon) and the wordmark's Daytime then Evening files.
        const hubArt = 'hubIcon' in source ? source.hubIcon : source.icon;
        const icons = hubArt.day === hubArt.evening ? [hubArt.day] : [hubArt.day, hubArt.evening];
        expect(rowFiles).toEqual([...icons, source.wordmark.day, source.wordmark.evening]);
        // Same file, never resized by attribute into another shape: natural width and height are set.
        expect(row).toContain(`width="${source.wordmark.width}" height="${source.wordmark.height}"`);
        expect(row.match(/<img\b[^>]*>/g)!.every((tag) => /\bwidth="\d+"/.test(tag) && /\bheight="\d+"/.test(tag))).toBe(true);
      } else {
        // No artwork on the card: no image on the hub row either, and the same glyph in the tile.
        expect(cardFiles).toEqual([]);
        expect(rowFiles).toEqual([]);
        if (source.kind === 'text') {
          expect(cardHtml).toContain(`>${source.text}</span>`);
          expect(row).toContain(`>${source.text}</span>`);
        }
      }
    });
  }
});

describe('the shared logo source equals what the game pages use (GameFrame.astro)', () => {
  const frameIds: ReadonlyArray<readonly [GameLogoKey, string]> = [['vialo', 'pulse'], ['tachyyy', 'stat'], ['piccline', 'suture']];
  for (const [key, id] of frameIds) {
    it(`${key}: same wordmark files, and the hub's icon files`, () => {
      const config = frameConfig(id);
      const source = gameLogos[key];
      if (source.kind !== 'image') throw new Error('image art expected');
      expect(frameValue(config, 'wordmarkSrc')).toBe(source.wordmark.day);
      expect(frameValue(config, 'wordmarkEveningSrc')).toBe(source.wordmark.evening);
      if (key === 'tachyyy') {
        // GameFrame draws the tachyyy icon as a Daytime/Evening pair, outside its configs table.
        expect(frame).toContain(`class="logo-day" src="${source.icon.day}"`);
        expect(frame).toContain(`class="logo-evening" src="${source.icon.evening}"`);
      } else {
        expect(frameValue(config, 'iconSrc')).toBe(source.icon.day);
        expect(source.icon.evening).toBe(source.icon.day);
      }
    });
    it(`${key}: the carousel's wordmark is the game page's Daytime wordmark (the card is cream in both palettes)`, () => {
      const source = gameLogos[key];
      if (source.kind !== 'image') throw new Error('image art expected');
      expect(source.card.wordmark).toBe(source.wordmark.day);
    });
  }
  it('has no difference left: every surface draws the same icon file per palette (tachyyy: Light file by day, Evening file at night, 2026-11-28)', () => {
    const differing = frameIds.filter(([key]) => {
      const source = gameLogos[key];
      return source.kind === 'image' && source.card.icon !== source.icon.day;
    }).map(([key]) => key);
    expect(differing).toEqual([]);
    for (const key of ['vialo', 'tachyyy', 'piccline'] as const) {
      const source = gameLogos[key];
      if (source.kind !== 'image') throw new Error('image art expected');
      if (key === 'tachyyy') continue;
      expect(source.icon.evening).toBe(source.icon.day);
    }
    expect(gameLogos.tachyyy.icon.day).toBe('/brand/games/tachyyy-light.svg');
    expect(gameLogos.tachyyy.icon.evening).toBe('/brand/games/tachyyy-dark.svg');
    // The carousel's cream cards always show the Light file.
    expect(gameLogos.tachyyy.card.icon).toBe('/brand/games/tachyyy-light.svg');
  });
  it('has the same glyphs as the game page for crossword, sudoku and hello cards', () => {
    expect(frameConfig('cueword')).toContain("iconType: 'grid'");
    expect(frameConfig('triage')).toContain("iconType: '9'");
    expect(frameConfig('hello-cards')).toContain("iconType: 'hi'");
    expect(frame).toContain('game-frame-emblem-9">9<');
    expect(frame).toContain('game-frame-emblem-hi">hi<');
    expect(gameLogos.sudoku.text).toBe('9');
    expect(gameLogos.helloCards.text).toBe('hi');
  });
});

describe("wordpill's artwork (the game formerly called vialo; Christian's script name and wp capsule, 2026-11-27)", () => {
  const dir = new URL('../../public/design/games-v2/assets/', import.meta.url);
  const read = (name: string) => readFileSync(new URL(name, dir), 'utf8');
  const day = read('wordpill-wordmark-light.svg');
  const evening = read('wordpill-wordmark-dark.svg');
  const icon = read('wordpill-icon-l1.svg');

  it('is drawn in outlines only: no live text, so it looks the same everywhere', () => {
    for (const svg of [day, evening, icon]) {
      expect(svg).not.toMatch(/<text|font-family|<image/);
    }
    // The logo and the name are each their letters plus one underline stroke.
    expect(icon.match(/<path /g)).toHaveLength(2);
    expect(day.match(/<path /g)).toHaveLength(2);
    expect(evening.match(/<path /g)).toHaveLength(2);
  });

  it('writes the name on its own, with no capsule and no outline: plain deep green in Light, plain white in Evening', () => {
    const letters = (svg: string) => svg.match(/<path d="([^"]+)"/)![1];
    expect(letters(evening)).toBe(letters(day));
    expect(day).not.toContain('<rect');
    expect(evening).not.toContain('<rect');
    // Christian, 2026-11-27: all white on the dark page, with no green outline; no white outline on the light one.
    expect(day).toContain('fill="#053321"/>');
    expect(evening).toContain('fill="#ffffff"/>');
    for (const svg of [day, evening]) expect(svg).not.toContain('paint-order');
    expect(day).not.toContain('#ffffff');
    expect(evening).not.toContain('#0e5a3d');
    // The name climbs to the right at a slight incline over an underline (Christian, 2026-11-27).
    for (const svg of [day, evening]) expect(svg).toContain('<g transform="rotate(-4 150 50)">');
  });

  it('keeps the capsule for the logo: a plain deep green w over an underline, like the name, inside a thin bronze rim', () => {
    expect(icon.match(/<rect /g)).toHaveLength(1);
    expect(icon).toContain('<linearGradient id="wordpill-icon-sky"');
    expect(icon).toContain('stroke="#6b5243" stroke-width="1.5"');
    expect(icon).toContain('<g transform="rotate(-4 50 50)">');
    expect(icon).toContain('fill="#053321"/>');
    expect(icon).toContain('stroke="#053321" stroke-width="2.4"');
    expect(icon).not.toContain('paint-order');
  });

  it('is the wordmark and icon on every surface: Evening art on the hub and game page, Daytime on the cream carousel', () => {
    expect(gameLogos.vialo.wordmark).toEqual({ day: '/design/games-v2/assets/wordpill-wordmark-light.svg', evening: '/design/games-v2/assets/wordpill-wordmark-dark.svg', width: 300, height: 100 });
    expect(gameLogos.vialo.icon.day).toBe('/design/games-v2/assets/wordpill-icon-l1.svg');
    expect(gameLogos.vialo.icon.evening).toBe(gameLogos.vialo.icon.day);
    expect(gameLogos.vialo.card.wordmark).toBe(gameLogos.vialo.wordmark.day);
    expect(frameValue(frameConfig('pulse'), 'wordmarkSrc')).toBe(gameLogos.vialo.wordmark.day);
    expect(frameValue(frameConfig('pulse'), 'wordmarkEveningSrc')).toBe(gameLogos.vialo.wordmark.evening);
    expect(frameValue(frameConfig('pulse'), 'iconSrc')).toBe(gameLogos.vialo.icon.day);
    expect(frameValue(frameConfig('pulse'), 'brandName')).toBe('wordpill');
  });

  it('leaves no built page or stylesheet pointing at the old vialo artwork (the files stay in the repo for now)', () => {
    const oldArt = /vialo-(?:wordmark|icon)[\w-]*\.svg|brand\/games\/vialo-/;
    const walk = (dirUrl: URL): string[] =>
      readdirSync(dirUrl, { withFileTypes: true }).flatMap((entry) => {
        const child = new URL(entry.name + (entry.isDirectory() ? '/' : ''), dirUrl);
        return entry.isDirectory() ? walk(child) : /\.(html|css)$/.test(entry.name) ? [fileURLToPath(child)] : [];
      });
    const files = walk(new URL('../../dist/', import.meta.url));
    expect(files.length).toBeGreaterThan(10);
    const offenders = files.filter((file) => oldArt.test(readFileSync(file, 'utf8')));
    expect(offenders).toEqual([]);
  });
});

describe("piccline's wordmark is drawn larger so it stands a little above the others' (Christian, 2026-11-25)", () => {
  it('scales both of its files by one token (its lowercase is a third of its box, so well above 10 to 15 percent), in every place', () => {
    const scale = Number(tokens.match(/--piccline-wordmark-scale:\s*([\d.]+)/)![1]);
    expect(scale).toBeGreaterThanOrEqual(1.1);
    expect(scale).toBeLessThanOrEqual(1.6);
    expect(globalCss).toContain('img[src$="piccline-wordmark-light.svg"],\n  img[src$="piccline-wordmark-dark.svg"] {\n    scale: var(--piccline-wordmark-scale);');
    const source = gameLogos.piccline;
    if (source.kind !== 'image') throw new Error('image art expected');
    expect(source.wordmark.day.endsWith('piccline-wordmark-light.svg')).toBe(true);
    expect(source.wordmark.evening.endsWith('piccline-wordmark-dark.svg')).toBe(true);
  });
});

describe('the game deck on a game page shows the same art as the carousel, hub and sidebar (Christian, 2026-11-25)', () => {
  const deckSource = readFileSync(new URL('../../src/components/GameDeck.astro', import.meta.url), 'utf8');
  const deckPage = readFileSync(new URL('../../dist/play/sudoku.html', import.meta.url), 'utf8');
  const deckItem = (id: string) => {
    const match = deckPage.match(new RegExp(`<li class="game-deck-item"[^>]*data-game="${id}"[\\s\\S]*?</li>`));
    if (!match) throw new Error(`the built sudoku page has no ${id} deck card`);
    return match[0];
  };

  it('builds no logo path of its own', () => {
    expect(deckSource).not.toMatch(/\/brand\/games|games-v2\/assets|\.svg/);
    expect(deckSource).toContain("from '../config/gamelogos'");
  });

  for (const [key, id] of [['vialo', 'pulse'], ['piccline', 'suture']] as const) {
    it(`${key}: the deck's icon and wordmark files are gamelogos' files, Light and Evening`, () => {
      const source = imageLogo(key);
      const found = new Set(srcs(deckItem(id)));
      expect(found).toEqual(new Set([...Object.values(source.deckIcon ?? source.icon), source.wordmark.day, source.wordmark.evening]));
    });
  }

  it('tachyyy (a draft game, so on the page only when drafts are shown): its deck art is gamelogos\' light icon and wordmarks', () => {
    const page = readFileSync(new URL('../../dist/play/sudoku.html', import.meta.url), 'utf8');
    if (!page.includes('data-game="stat"')) return;
    const found = new Set(srcs(deckItem('stat')));
    expect(found).toEqual(new Set([gameLogos.tachyyy.icon.day, gameLogos.tachyyy.wordmark.day, gameLogos.tachyyy.wordmark.evening]));
  });
});

// The side deck (src/components/GameDeck.astro) reads gameLogos too. A game page with every other game open (the e2e build
// shows drafts) is read from the built dist/, so a deck tile can never go back to its own glyph (crossword once showed "+").
describe('the side deck draws the same logo as every other surface', () => {
  const deckGames: ReadonlyArray<{ deckId: string; key: GameLogoKey }> = [
    { deckId: 'pulse', key: 'vialo' },
    { deckId: 'hello-cards', key: 'helloCards' },
    { deckId: 'triage', key: 'sudoku' },
    { deckId: 'cueword', key: 'crossword' },
    { deckId: 'suture', key: 'piccline' },
    { deckId: 'stat', key: 'tachyyy' },
  ];
  const deckPage = (name: string) => readFileSync(new URL(`../../dist/play/${name}.html`, import.meta.url), 'utf8');
  // A page leaves its own game out of its deck, so sudoku's card is read from the hello cards page and the rest from sudoku's.
  const pageFor = (deckId: string) => deckPage(deckId === 'triage' ? 'hello-cards' : 'sudoku');
  // A game that is closed in this build (a draft, in a plain build) has no card; those cards are covered by the source check
  // below and by the e2e build, which shows drafts.
  const cardOf = (deckId: string) => pageFor(deckId).match(new RegExp(`<li class="game-deck-item"[^>]*data-game="${deckId}"[\\s\\S]*?</li>`))?.[0];
  const deckSource = readFileSync(new URL('../../src/components/GameDeck.astro', import.meta.url), 'utf8');

  it('reads every glyph from gameLogos in the source: no glyph literal of its own', () => {
    expect(deckSource).not.toMatch(/glyph: '/);
    expect(deckSource).toContain("glyph: glyphOf('crossword')");
    expect(deckSource).toContain("glyph: glyphOf('sudoku')");
    expect(deckSource).toContain("glyph: glyphOf('helloCards')");
    expect(deckSource).toContain("imageLogo('piccline').deckIcon");
  });

  it('shows the crossword as the drawn grid, never a "+"', () => {
    const item = cardOf('cueword');
    if (!item) return;
    expect(item).not.toContain('>+<');
    expect(item).not.toContain('game-deck-glyph');
    expect(item.match(/<span class="game-deck-grid"/g)).toHaveLength(2);
    const cells = [...item.matchAll(/class="game-deck-grid-cell( is-filled)?"/g)].slice(0, 9).map((m) => Boolean(m[1]));
    expect(cells).toEqual([...crosswordGridCells]);
    expect(gameLogos.crossword.kind).toBe('grid');
  });

  for (const { deckId, key } of deckGames) {
    it(`${key}: the deck card's tile is gameLogos' ${gameLogos[key].kind} logo`, () => {
      const source = gameLogos[key];
      const item = cardOf(deckId);
      if (!item) return;
      const tileImgs = [...item.matchAll(/<img class="game-deck-tile-art[^"]*" src="([^"]+)"/g)].map((m) => m[1]);
      if (source.kind === 'image') {
        const icon = 'deckIcon' in source && source.deckIcon ? source.deckIcon : source.icon;
        // Two tiles (top and bottom corner), each a Daytime then an Evening file.
        expect(tileImgs).toEqual([icon.day, icon.evening, icon.day, icon.evening]);
        expect(item).not.toContain('game-deck-glyph');
        expect(item).not.toContain('game-deck-grid');
      } else if (source.kind === 'grid') {
        expect(tileImgs).toEqual([]);
        expect(item).toContain('game-deck-grid');
      } else {
        expect(tileImgs).toEqual([]);
        expect(item.match(new RegExp(`class="game-deck-glyph${'italic' in source && source.italic ? ' is-italic' : ''}">${source.text}</span>`, 'g'))).toHaveLength(2);
      }
    });
  }
});
