import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

describe('account settings page (/account)', () => {
  it('centers the main account settings heading', () => {
    const html = readFileSync(resolve('dist/account.html'), 'utf8');
    expect(html).toMatch(/<h1 id="account-heading"[^>]*text-center/);
  });
});
