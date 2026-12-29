import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');

// Every existing question island keeps its check/next, read-aloud and flag in one bottom row inside its box.
const islands = [
  'src/islands/QuestionsPlayer.tsx',
  'src/islands/FillInBoard.tsx',
  'src/islands/AdaptiveStudySession.tsx',
  'src/islands/ReviewSession.tsx',
];
// Islands with multiple-choice options also carry the cross-out.
const choiceIslands = ['src/islands/QuestionsPlayer.tsx', 'src/islands/FillInBoard.tsx'];

describe('sitewide question pages', () => {
  it('learn mode keeps its own focused controls (task-study/learn-focus): listen button, flag and "don\'t know?"', () => {
    const source = read('src/islands/LearnSession.tsx');
    expect(source).toContain('<SpeakButton');
    expect(source).toContain('data-testid="learn-flag"');
    expect(source).toContain("Don't know?");
    expect(source).not.toContain('<QuestionActions');
  });
  it.each(islands)('%s uses the shared bottom row', (path) => {
    const source = read(path);
    expect(source).toContain('<QuestionActions');
    expect(source).toContain('IconButton');
  });
  it.each(choiceIslands)('%s has cross-out buttons and the number keys', (path) => {
    const source = read(path);
    expect(source).toContain('<CrossOutButton');
    expect(source).toContain('useChoiceShortcuts');
  });
  it('has one read-aloud system: the bottom row, card and math board use the shared control', () => {
    expect(read('src/islands/QuestionParts.tsx')).toContain("import('./question-shell/QuestionReadAloudButton')");
    expect(read('src/islands/SpeakButton.tsx')).toContain("from './question-shell/CardReadAloudButton'");
    expect(read('src/islands/ScratchBoard.tsx')).toContain('<MathReadAloudButton text={speech}');
    for (const skin of ['Card', 'Math', 'Question']) {
      expect(read(`src/islands/question-shell/${skin}ReadAloudButton.tsx`)).toContain("from './ReadAloudButton'");
    }
    expect(read('src/islands/question-shell/ReadAloudButton.tsx')).toContain("from './useReadAloud'");
    expect(read('src/islands/readaloud.ts')).toContain("from '../lib/read-aloud'");
    expect(read('src/lib/math-board/speech.ts')).toContain("from '../read-aloud'");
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
