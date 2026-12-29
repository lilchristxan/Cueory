import { readdirSync, readFileSync } from 'node:fs';
import { basename, dirname, extname, posix, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = resolve(import.meta.dirname, '../..');
const CODE_EXTENSIONS = new Set(['.ts', '.tsx', '.astro', '.mjs', '.mts', '.js']);
const IMPORT_SPECIFIER_RE =
  /(?:import|export)\s+(?:type\s+)?(?:[^'"`]*?\s+from\s+)?['"]([^'"`]+)['"]|import\(\s*['"]([^'"`]+)['"]\s*\)/g;

function walk(dir: string): string[] {
  const results: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = posix.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walk(full));
    } else if (CODE_EXTENSIONS.has(extname(entry.name))) {
      results.push(full);
    }
  }
  return results;
}

function stripCodeExt(filePath: string): string {
  const ext = extname(filePath);
  return CODE_EXTENSIONS.has(ext) ? filePath.slice(0, -ext.length) : filePath;
}

describe('case-colliding imports', () => {
  it('requires an explicit extension when an extensionless import targets a case-colliding non-.ts file', () => {
    const srcFiles = walk(posix.join(ROOT, 'src'));
    const testFiles = walk(posix.join(ROOT, 'tests'));
    const allFiles = [...srcFiles, ...testFiles];

    const byLowerStem = new Map<string, string[]>();
    for (const file of allFiles) {
      const key = stripCodeExt(file).toLowerCase();
      const group = byLowerStem.get(key) ?? [];
      group.push(file);
      byLowerStem.set(key, group);
    }

    const collidingStems = new Map<string, string[]>();
    for (const [key, group] of byLowerStem) {
      if (group.length > 1) collidingStems.set(key, group);
    }

    const violations: string[] = [];
    for (const file of allFiles) {
      const content = readFileSync(file, 'utf8');
      const dir = dirname(file);
      IMPORT_SPECIFIER_RE.lastIndex = 0;
      let match: RegExpExecArray | null;
      while ((match = IMPORT_SPECIFIER_RE.exec(content)) !== null) {
        const specifier = match[1] ?? match[2];
        if (!specifier || !specifier.startsWith('.')) continue;
        if (CODE_EXTENSIONS.has(extname(specifier))) continue;

        const resolved = posix.normalize(posix.join(dir, specifier));
        const colliding = collidingStems.get(resolved.toLowerCase());
        if (!colliding) continue;

        // Extensionless resolution checks .ts before .tsx; if the specifier's basename does not match
        // an exact-case .ts sibling in the colliding pair, a case-insensitive filesystem resolves to the wrong file.
        const wantedStem = basename(resolved);
        const exactTsMatch = colliding.some(
          (candidate) => extname(candidate) === '.ts' && basename(stripCodeExt(candidate)) === wantedStem,
        );
        if (!exactTsMatch) {
          const relFile = file.slice(ROOT.length + 1);
          const pair = colliding.map((p) => p.slice(ROOT.length + 1)).join(' vs ');
          violations.push(`${relFile}: extensionless import '${specifier}' collides (${pair})`);
        }
      }
    }

    expect(violations).toEqual([]);
  });
});
