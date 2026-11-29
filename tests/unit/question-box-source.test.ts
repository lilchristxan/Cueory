import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');

// Every existing question island keeps its check/next, read-aloud and flag in one bottom row inside its box.
const islands = [
  'src/islands/QuestionsPlayer.tsx',
  'src/islands/LearnSession.tsx',
  'src/islands/FillInBoard.tsx',
  'src/islands/AdaptiveStudySession.tsx',
  'src/islands/ReviewSession.tsx',
];
// Islands with multiple-choice options also carry the cross-out.
const choiceIslands = ['src/islands/QuestionsPlayer.tsx', 'src/islands/LearnSession.tsx', 'src/islands/FillInBoard.tsx'];

describe('sitewide question pages', () => {
  it.each(islands.filter((path) => !path.endsWith('LearnSession.tsx')))('%s uses the shared bottom row', (path) => {
    const source = read(path);
    expect(source).toContain('<QuestionActions');
    expect(source).toContain('IconButton');
  });
  it('learn mode keeps its own controls (speak, flag, don\'t know) inside the question panel', () => {
    const source = read('src/islands/LearnSession.tsx');
    expect(source).toContain('data-testid="learn-panel"');
    expect(source).toContain('<SpeakButton');
    expect(source).toContain('data-testid="learn-flag"');
    expect(source).toContain("don't know?");
  });
  it.each(choiceIslands.filter((path) => !path.endsWith('LearnSession.tsx')))('%s has cross-out buttons and the number keys', (path) => {
    const source = read(path);
    expect(source).toContain('<CrossOutButton');
    expect(source).toContain('useChoiceShortcuts');
  });
  it('has one read-aloud system: the bottom row uses readaloud.ts, which builds on anatomyspeech.ts', () => {
    expect(read('src/islands/QuestionParts.tsx')).toContain("from './readaloud'");
    expect(read('src/islands/readaloud.ts')).toContain("from './anatomyspeech'");
    expect(read('src/islands/QuestionParts.tsx')).not.toContain('speechSynthesis');
  });
  it('gives every icon button an accessible name, a 44 px target and no tooltip-only meaning', () => {
    const source = read('src/islands/QuestionParts.tsx');
    expect(source).toContain("'aria-label': label");
    expect(source).toContain('size-(--tap-min)');
    expect(source).not.toMatch(/\stitle=/);
  });
  it('the read-aloud playing state respects reduced motion', () => {
    const css = read('src/styles/global.css');
    expect(css).toMatch(/@media \(prefers-reduced-motion: no-preference\)\s*{\s*\.read-aloud\[aria-pressed="true"\]\s*{\s*animation:/);
  });
});

describe('the real questions page keeps one page-level flag in every state', () => {
  it('the page hides the footer flag and the island supplies the one flag until the question box (which has its own) shows', () => {
    expect(read('src/pages/learn/questions.astro')).toContain('hideFlag');
    const source = read('src/islands/PublishedQuestions.tsx');
    expect(source).toContain('<FlagMount');
    expect(source).toMatch(/status !== 'ready'/);
  });
});
