import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');

// Christian's rule (28 Nov 2026): on every question page the background outside the box is a writable board.
const islands = [
  'src/islands/QuestionsPlayer.tsx',
  'src/islands/LearnSession.tsx',
  'src/islands/FillInBoard.tsx',
  'src/islands/AdaptiveStudySession.tsx',
  'src/islands/ReviewSession.tsx',
];

describe('the scratch board around question boxes', () => {
  it.each(islands)('%s draws its question inside the board and keeps the one action row in the box', (path) => {
    const source = read(path);
    if (path.endsWith('QuestionsPlayer.tsx')) {
      expect(source).toContain("from './question-shell/QuestionShell'");
      expect(source).toContain('<QuestionShell layout="page" surface={surface}');
    } else {
      expect(source).toContain("from './QuestionBoard'");
      expect(source).toContain('<QuestionBoard');
    }
    // Learn mode is the focused study screen (staging, 2026-11-29): its controls (speak, flag, don't know) are its own.
    if (path.endsWith('LearnSession.tsx')) {
      expect(source).toContain('<SpeakButton');
      expect(source).toContain('data-testid="learn-flag"');
      expect(source).toContain("Don't know?");
    } else {
      expect(source).toContain('<QuestionActions');
    }
  });

  it.each(islands)('%s asks for no calculator or rounding panel (those are for math pages only)', (path) => {
    const source = read(path);
    expect(source).not.toMatch(/<(?:QuestionBoard|QuestionShell)[^>]*calculator/);
    expect(source).not.toMatch(/<(?:QuestionBoard|QuestionShell)[^>]*rounding/);
  });

  it('shows the calculator only when the page asks for it, and has no rounding control at all', () => {
    const layers = read('src/islands/question-shell/PageBoardLayers.tsx');
    expect(layers).toContain('calculator = false');
    expect(layers).toMatch(/\{calculator \? <IconButton icon="calc"/);
    expect(layers).toMatch(/calculator && panel === 'calc'/);
    expect(layers).not.toMatch(/rounding|RoundingPanel|icon="sliders"|rounding-button/i);
    for (const path of ['src/islands/question-shell/QuestionShell.tsx', 'src/islands/BoardLayers.tsx', 'src/islands/ScratchBoard.tsx', 'src/islands/ScratchBoardPanels.tsx']) {
      expect(read(path), path).not.toMatch(/RoundingPanel|icon="sliders"|rounding-button|rounding-panel/);
    }
  });

  it('keeps the rounding settings on the course page, behind the practice gate', () => {
    const page = read('src/pages/learn/math/index.astro');
    expect(page).toMatch(/\{shown && \(\s*<>\s*<MathRoundingSettings client:only="react" \/>\s*<noscript>/);
    const island = read('src/islands/MathRoundingSettings.tsx');
    expect(island).toContain('data-testid="math-rounding"');
    expect(island).toContain('ROUNDING_ROWS');
  });

  it('adds no second read-aloud or flag: those stay in the question box row', () => {
    for (const path of ['src/islands/question-shell/QuestionShell.tsx', 'src/islands/question-shell/PageBoardLayers.tsx', 'src/islands/BoardLayers.tsx', 'src/islands/BoardFrame.tsx']) {
      const source = read(path);
      expect(source, path).not.toMatch(/testId="read-aloud"|FlagMount|speechSynthesis|label="flag|ReadAloud/);
    }
  });

  it('keeps hide-tools, tachyyy and zoom on the board', () => {
    const layers = read('src/islands/question-shell/PageBoardLayers.tsx');
    expect(layers).toContain('Hide the tools for a clean board');
    expect(layers).toContain('tachyyy mode: race the clock');
    const shared = read('src/islands/BoardLayers.tsx');
    expect(shared).toContain('Zoom out: more room to write');
    expect(shared).toContain('Zoom in');
  });

  it('is never needed to answer: the board is aria-hidden and its pointer listeners are not props', () => {
    const shared = read('src/islands/BoardLayers.tsx');
    expect(shared).toMatch(/className="mb-pad"[\s\S]{0,120}aria-hidden="true"/);
    expect(shared).toContain("pad.addEventListener('pointerdown'");
    expect(shared).not.toMatch(/onPointer(Down|Move|Up)=/);
  });

  it('loads the board after the page opens, so a study page keeps its first-load budget, and survives a failed load', () => {
    const board = read('src/islands/question-shell/QuestionShell.tsx');
    expect(board).toMatch(/lazy\(async/);
    expect(board).toContain("import('./PageBoardLayers')");
    expect(board).toContain('catch');
    // The eager file holds no drawing code.
    expect(board).not.toMatch(/import BoardLayers|BoardModel/);
  });

  it('puts the question before the tools in reading order on the study pages', () => {
    const board = read('src/islands/question-shell/QuestionShell.tsx');
    expect(board.indexOf('<BoardStage')).toBeGreaterThan(-1);
    expect(board.indexOf('<BoardStage')).toBeLessThan(board.indexOf('<Layers'));
  });

  it('shares one board model between the math pages and the study pages', () => {
    expect(read('src/islands/BoardShell.tsx')).toContain("import BoardLayers");
    expect(read('src/islands/ScratchBoard.tsx')).toContain("import BoardShell");
    expect(read('src/islands/question-shell/PageBoardLayers.tsx')).toContain("import BoardLayers");
    expect(read('src/islands/BoardLayers.tsx')).toContain('new BoardModel(');
  });

  it('keeps the old page board names as compatibility exports', () => {
    expect(read('src/islands/QuestionBoard.tsx')).toContain("from './question-shell/QuestionShell'");
    expect(read('src/islands/QuestionBoardLayers.tsx')).toContain("from './question-shell/PageBoardLayers'");
  });

  it('the zoom floor stays at 70% and the box row is counter-scaled so its buttons stay 44 px', () => {
    const css = read('src/styles/math-board.css');
    expect(css).toMatch(/\.qb-content \[data-testid="question-actions"\] \{ zoom: var\(--mb-inv\); \}/);
    expect(read('src/lib/math-board/board.ts')).toContain('ZOOM_FLOOR = 0.7');
  });

  it('draws the study-page board in the same Light and Evening tokens as the math pages, with no raw colours', () => {
    const css = read('src/styles/math-board.css');
    const section = css.slice(css.indexOf('The board on the ordinary study pages'));
    expect(section).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgba?\(/);
    expect(read('src/styles/tokens.css')).toContain('--mb-bleed-left');
  });

  it.each([
    'src/pages/learn/[lesson]/learn-mode.astro',
    'src/pages/learn/[lesson]/fill-in.astro',
    'src/pages/learn/questions.astro',
    'src/pages/learn/study-skills/questions.astro',
    'src/pages/preview/adaptive-learning.astro',
  ])('%s loads the board styles itself, since the board code arrives later', (path) => {
    expect(read(path)).toMatch(/import '(\.\.\/)+styles\/math-board\.css';/);
  });
});
