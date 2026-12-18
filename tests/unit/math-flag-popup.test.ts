import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const walk = (dir: string): string[] => readdirSync(dir).flatMap((n) => (statSync(join(dir, n)).isDirectory() ? walk(join(dir, n)) : [join(dir, n)]));
const files = [...walk('src/pages/learn/math'), 'src/islands/ScratchBoard.tsx', 'src/islands/ScratchBoardParts.tsx', 'src/islands/MathPretest.tsx', 'src/islands/mathnav.ts'];

describe('math pages use the shared flag dialog', () => {
  it('has no mailto flag or flagHref left', () => {
    for (const file of files) expect(readFileSync(file, 'utf8'), file).not.toMatch(/flagMailto|flagHref|mailto:/);
  });
  it('the question flag opens the shared dialog through the same opener hook the games use', () => {
    expect(readFileSync('src/islands/ScratchBoard.tsx', 'utf8')).toMatch(/flagOpener[^\n]*testId="flag"/);
    expect(readFileSync('src/islands/ScratchBoardParts.tsx', 'utf8')).toMatch(/data-game-flag/);
    expect(readFileSync('src/islands/FlagForm.tsx', 'utf8')).toMatch(/closest<HTMLElement>\('\[data-game-flag\]'\)/);
  });
});
