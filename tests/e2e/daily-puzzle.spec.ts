import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page, type Route } from '@playwright/test';
import { build } from 'esbuild';
import { readdirSync, readFileSync } from 'node:fs';
import { dayNumber, puzzleForDay } from '../../src/islands/pulse';
import { fixClock, markPanelsSeen } from './clock';
import { silenceGameSound } from './quiet-games';

/**
 * Each day's real puzzle and theme (D-61). The built site has no database address, so these tests open the real built
 * pages with one thing swapped: the game's own island runs from its source as a build with a database would have it. The
 * project is made up, every request to it is answered below, and each "real" puzzle is one of the public samples.
 */
const PROJECT = 'https://abcdefghijklmnopqrst.supabase.co';
const KEY = 'sb_publishable_example_not_a_real_key';
const NOON = new Date('2026-12-29T12:00:00');
const DATE = '2026-12-29';

const samples = (game: string) => readdirSync(new URL(`../../content/games/${game}/`, import.meta.url)).sort()
  .map((name) => ({ id: name.replace('.json', ''), sample: true, ...JSON.parse(readFileSync(new URL(`../../content/games/${game}/${name}`, import.meta.url), 'utf8')) }));
const words = samples('pulse');
const boards = samples('suture').filter((board) => board.format === 'path');
const crosswords = samples('cueword').filter((puzzle) => puzzle.level);
const starters = samples('hello-cards')[0].starters;
const sampleToday = <T,>(list: T[]) => puzzleForDay(list, dayNumber(NOON))!;
const another = <T,>(list: T[]) => list.find((entry) => entry !== sampleToday(list))!;

const row = (game: string, puzzle: unknown) => ({ game, date: DATE, puzzle });
const theme = row('theme', { theme: 'sample theme', occasion: 'a sample day' });
const real = {
  word: another(words).word as string,
  board: { ...another(boards), id: `${DATE}-00000000`, sample: false },
  crossword: { ...crosswords.find((puzzle) => puzzle.level === 'easy')!, id: `${DATE}-easy-00000000`, sample: false },
};
for (const clue of [...real.crossword.clues.across, ...real.crossword.clues.down]) clue.text = '[stand-in clue]';

const GAMES = {
  wordpill: { props: { puzzles: words, framed: true }, feed: 'pulse' },
  crossword: { props: { puzzles: crosswords, name: 'crossword', framed: true }, feed: 'cueword' },
  piccline: { props: { puzzles: boards, name: 'piccline', boardOnly: true, framed: true }, feed: 'suture' },
  'hello-cards': { props: { starters }, feed: 'hello-cards' },
} as const;

let withDatabase: string;
test.beforeAll(async () => {
  const result = await build({
    stdin: { contents: `
      import { createRoot } from 'react-dom/client';
      import wordpill from './src/islands/VialoGame.tsx';
      import crossword from './src/islands/CuewordToday.tsx';
      import piccline from './src/islands/SutureToday.tsx';
      import hello from './src/islands/HelloCards.tsx';
      import { showDayTheme } from './src/islands/dailypuzzle.ts';
      const holder = document.getElementById('with-database');
      if (holder) {
        const Game = { wordpill, crossword, piccline, 'hello-cards': hello }[holder.dataset.game];
        createRoot(holder).render(<Game {...JSON.parse(holder.dataset.props)} />);
      }
      void showDayTheme(document);
    `, resolveDir: process.cwd(), loader: 'tsx' },
    bundle: true, write: false, format: 'iife', platform: 'browser', jsx: 'automatic', logLevel: 'silent',
    resolveExtensions: ['.ts', '.tsx', '.js', '.jsx', '.json'],
    // The page already links the games' built styles. Without its word list, wordpill takes any five letters.
    loader: { '.css': 'empty' },
    external: ['*?raw'],
    define: {
      'process.env.NODE_ENV': '"production"',
      'import.meta.env.PUBLIC_SUPABASE_URL': JSON.stringify(PROJECT),
      'import.meta.env.PUBLIC_SUPABASE_PUBLISHABLE_KEY': JSON.stringify(KEY),
      'import.meta.env.PUBLIC_BUILD_ID': '"fixture"',
    },
  });
  withDatabase = result.outputFiles[0]!.text;
});

/** Opens a built page as a build with a database would show it, and returns the requests the project got. */
async function open(page: Page, path: string, answer: (route: Route) => unknown) {
  const asked: { url: string; headers: Record<string, string> }[] = [];
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
  await page.route(`${PROJECT}/**`, async (route) => {
    const request = route.request();
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    asked.push({ url: request.url(), headers: request.headers() });
    const reply = await answer(route);
    if (reply !== undefined) await route.fulfill({ status: 200, headers: cors, json: reply });
  });
  const name = path.replace('/play/', '') as keyof typeof GAMES;
  await page.route('**/with-database.js', (route) => route.fulfill({ contentType: 'text/javascript', body: withDatabase }));
  await page.route((url) => url.pathname === path, (route) => {
    let html = readFileSync(`dist${path}.html`, 'utf8')
      // This page's policy names no database (supabasecsp.ts adds the address in a build that has one).
      .replace(/<meta http-equiv="content-security-policy"[^>]*>/i, '')
      .replace('</body>', '<script defer src="/with-database.js"></script></body>');
    if (name in GAMES) {
      const holder = `<div id="with-database" data-game="${name}" data-props="${JSON.stringify(GAMES[name].props).replaceAll('&', '&amp;').replaceAll('"', '&quot;')}"></div>`;
      const island = /<astro-island[^>]*component-url="[^"]*\/(?:VialoGame|CuewordToday|SutureToday|HelloCards)\.[^>]*>[\s\S]*?<\/astro-island>/;
      expect(html).toMatch(island);
      html = html.replace(island, () => holder);
    }
    return route.fulfill({ contentType: 'text/html', body: html });
  });
  await page.goto(path);
  return asked;
}

const themeLine = (page: Page) => page.getByTestId('day-theme');
const guess = async (page: Page, word: string) => {
  await page.getByLabel('your guess', { exact: true }).fill(word);
  await page.getByLabel('your guess', { exact: true }).press('Enter');
};
/** Where the parts of the page are, to the pixel. A board with no game in it yet shows nothing, so it has no place. */
const places = (page: Page) => page.evaluate(() =>
  ['.game-frame-back', '.game-frame-dateline', '.game-frame-corner', '.game-frame-controls-row', '.game-frame-board', '[data-testid="sample-note"]', '[data-testid="play-status"]']
    .map((selector) => [selector, document.querySelector(selector)] as const)
    .filter(([selector, part]) => part && !(selector === '.game-frame-board' && document.querySelector('#with-database')))
    .map(([selector, part]) => `${selector} ${part!.getBoundingClientRect().top} ${part!.getBoundingClientRect().left}`));

test.beforeEach(async ({ page }, info) => {
  await silenceGameSound(page);
  if (info.title.includes('midnight')) {
    await page.clock.install({ time: new Date('2026-12-29T23:59:30') });
    await markPanelsSeen(page);
  } else {
    await fixClock(page, NOON);
  }
});

test("wordpill plays the day's real word, shows its theme, and asks once with nothing about the visitor", async ({ page }) => {
  const asked = await open(page, '/play/wordpill', () => [row('pulse', { word: real.word, cue: 'a stand-in' }), theme]);
  await expect(themeLine(page)).toHaveText('sample theme');
  await guess(page, real.word);
  await expect(page.getByTestId('vialo-result')).toContainText('solved.');
  expect(asked.map(({ url }) => url)).toEqual([`${PROJECT}/rest/v1/rpc/daily_puzzle?game=pulse&day=${DATE}`]);
  expect(asked[0]!.headers.apikey).toBe(KEY);
  expect(asked[0]!.headers).not.toHaveProperty('authorization');
  expect(asked[0]!.headers).not.toHaveProperty('cookie');
});

for (const [name, answer] of [
  ['fails', (route: Route) => route.fulfill({ status: 500, body: 'sample failure' })],
  ['is not reachable', (route: Route) => route.abort()],
  ['never answers', () => new Promise(() => {})],
  ['has nothing for today', () => []],
] as const) {
  test(`wordpill quietly plays its sample when the database ${name}`, async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await open(page, '/play/wordpill', answer);
    await guess(page, sampleToday(words).word);
    await expect(page.getByTestId('vialo-result')).toContainText('solved.');
    await expect(themeLine(page)).toBeHidden();
    await expect(page.getByRole('alert')).toHaveCount(0);
    expect(errors).toEqual([]);
  });
}

test('the crossword plays the level that is loaded and the sample for the others', async ({ page }) => {
  await open(page, '/play/crossword', () => [row('cueword', real.crossword), theme]);
  await expect(page.getByText('[stand-in clue]').first()).toBeVisible();
  await page.getByRole('button', { name: 'medium, 7 by 7' }).click();
  await expect(page.getByText('[sample cue]').first()).toBeVisible();
  await expect(page.getByText('[stand-in clue]')).toHaveCount(0);
});

test("piccline plays the day's real board", async ({ page }) => {
  await open(page, '/play/piccline', () => [row('suture', real.board), theme]);
  await expect(page.getByTestId('suture-theme')).toContainText(real.board.clue);
});

test('a sample board started before the real one arrived stays today\'s board, with its progress', async ({ page }) => {
  await open(page, '/play/piccline', () => []);
  const sample = sampleToday(boards);
  const [found] = sample.words;
  for (const [r, c] of [...found.path, found.path.at(-1)]) await page.locator(`button[data-cell="${r},${c}"]`).click();
  await expect(page.getByTestId('suture-found')).toContainText(found.answer.toLowerCase());
  // The real board is loaded later in the day, and the visitor comes back.
  await open(page, '/play/piccline', () => [row('suture', real.board), theme]);
  await expect(page.getByTestId('suture-theme')).toContainText(sample.clue);
  await expect(page.getByTestId('suture-found')).toContainText(found.answer.toLowerCase());
});

test("hello cards put the day's own cards first and make one the prompt of the day", async ({ page }) => {
  const own = { id: 'patient-2026-12-29', category: 'patients', depth: 'small', text: 'A stand-in question for today?' };
  await open(page, '/play/hello-cards', () => [row('hello-cards', { starters: [own] }), theme]);
  await expect(page.getByTestId('hello-daily-text')).toHaveText(own.text);
  await page.getByTestId('hello-card').click();
  await expect(page.getByTestId('hello-card-text')).toHaveText(own.text);
});

test("hello cards left open across midnight drop yesterday's cards and ask for the new day's", async ({ page }) => {
  const own = (day: string) => ({ id: `patient-${day}`, category: 'patients', depth: 'small', text: `A stand-in question for ${day}?` });
  const asked = await open(page, '/play/hello-cards', (route) => {
    const day = new URL(route.request().url()).searchParams.get('day')!;
    return [{ game: 'hello-cards', date: day, puzzle: { starters: [own(day)] } }];
  });
  const daily = page.getByTestId('hello-daily-text');
  await expect(daily).toHaveText(own('2026-12-29').text);
  await page.clock.fastForward(60_000);
  await expect(daily).toHaveText(own('2026-12-30').text);
  expect(asked.map(({ url }) => new URL(url).searchParams.get('day'))).toEqual(['2026-12-29', '2026-12-30']);
  // Yesterday's card is out of the pile: the first card drawn is today's.
  await page.getByTestId('hello-card').click();
  await expect(page.getByTestId('hello-card-text')).toHaveText(own('2026-12-30').text);
});

for (const path of ['/play', '/play/sudoku', '/play/wordpill', '/play/tachyyy']) {
  test(`${path}: the theme appears without moving anything, and reads well in both palettes`, async ({ page }) => {
    let release!: () => void;
    const held = new Promise<void>((resolve) => { release = resolve; });
    await open(page, path, async () => { await held; return [theme]; });
    await page.waitForLoadState('load');
    await expect(page.locator('astro-island[ssr]')).toHaveCount(0);
    const before = await places(page);
    release();
    await expect(themeLine(page)).toBeVisible();
    await expect(themeLine(page)).toHaveText(path === '/play' ? 'sample theme · a sample day' : 'sample theme');
    expect(await places(page)).toEqual(before);
    if (path === '/play') await expect(page.getByText('for now these are sample puzzles')).toBeHidden();
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme });
      const { violations } = await new AxeBuilder({ page }).include('[data-testid="day-theme"]').withTags(['wcag2a', 'wcag2aa']).analyze();
      expect(violations).toEqual([]);
    }
  });
}

test('a build without a database asks for nothing and shows no theme', async ({ page }) => {
  const outside: string[] = [];
  page.on('request', (request) => { if (/supabase\.co|daily_puzzle/.test(request.url())) outside.push(request.url()); });
  for (const path of ['/play', ...Object.keys(GAMES).map((name) => `/play/${name}`), '/play/sudoku']) {
    await page.goto(path);
    await expect(page.locator('astro-island[ssr]')).toHaveCount(0);
    await expect(themeLine(page)).toBeHidden();
  }
  await expect(page.getByTestId('sudoku-section')).toBeVisible();
  expect(outside).toEqual([]);
});
