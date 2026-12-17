import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

const script = resolve(__dirname, '../../scripts/install-agent-skills.sh');
const made: string[] = [];

/** A throwaway checkout holding only the script, plus a "shared" folder outside it with one skill in it. */
function sandbox() {
  const base = mkdtempSync(join(tmpdir(), 'cueory-skills-'));
  made.push(base);
  const root = join(base, 'checkout');
  const shared = join(base, 'shared');
  mkdirSync(join(root, 'scripts'), { recursive: true });
  cpSync(script, join(root, 'scripts', 'install-agent-skills.sh'));
  mkdirSync(join(shared, 'skills', 'taste'), { recursive: true });
  writeFileSync(join(shared, 'skills', 'taste', 'SKILL.md'), 'someone else\'s copy');
  return { root, shared };
}

const run = (root: string) =>
  spawnSync('bash', [join(root, 'scripts', 'install-agent-skills.sh')], { encoding: 'utf8', timeout: 20_000 });

afterEach(() => {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('install-agent-skills.sh stays inside the checkout', () => {
  it('refuses a symlinked skills folder and leaves the shared folder untouched', () => {
    const { root, shared } = sandbox();
    mkdirSync(join(root, '.agents'));
    symlinkSync(join(shared, 'skills'), join(root, '.agents', 'skills'));

    const result = run(root);

    expect(result.status).toBe(1);
    expect(result.stderr).toContain('is a symlink');
    expect(existsSync(join(shared, 'skills', 'taste', 'SKILL.md'))).toBe(true);
  });

  it('refuses a symlinked parent folder', () => {
    const { root, shared } = sandbox();
    symlinkSync(shared, join(root, '.claude'));

    const result = run(root);

    expect(result.status).toBe(1);
    expect(result.stderr).toContain('is a symlink');
    expect(existsSync(join(shared, 'skills', 'taste', 'SKILL.md'))).toBe(true);
  });
});
