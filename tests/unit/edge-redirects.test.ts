import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

// The old wordpill address is sent on by Cloudflare before any page loads (public/_redirects, copied into dist/ by the
// build). Cloudflare reads one rule per line: source, destination, status.
const rules = readFileSync(new URL('../../public/_redirects', import.meta.url), 'utf8')
  .split('\n')
  .map((line) => line.trim())
  .filter((line) => line !== '' && !line.startsWith('#'))
  .map((line) => line.split(/\s+/));

describe('edge redirects (public/_redirects)', () => {
  it('sends the old vialo address to wordpill with a permanent redirect', () => {
    expect(rules).toContainEqual(['/play/vialo', '/play/wordpill', '301']);
  });

  it('sends each retired med-surg unit page u00 to u18 to the course library', () => {
    for (let i = 0; i < 19; i++) {
      expect(rules).toContainEqual([`/learn/medsurg/u${String(i).padStart(2, '0')}`, '/learn', '301']);
    }
  });

  it('sends the retired advertise page to the advertise card on the support page', () => {
    expect(rules).toContainEqual(['/advertise', '/support#advertise', '301']);
  });

  it('sends the retired progress page to the profile page', () => {
    expect(rules).toContainEqual(['/progress', '/profile', '301']);
  });

  it('every rule has a site-relative source and destination and a redirect status', () => {
    for (const [source, destination, status, ...rest] of rules) {
      expect(source).toMatch(/^\/[a-z0-9/-]+$/);
      expect(destination).toMatch(/^\/[a-z0-9/-]*(#[a-z0-9-]+)?$/);
      expect(['301', '302', '307', '308']).toContain(status);
      expect(rest).toEqual([]);
    }
  });
});
