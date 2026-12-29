import { describe, expect, it } from 'vitest';
import { opensOverlay, type LinkClick } from '../../src/scripts/breaklink';

const plain: LinkClick = { button: 0, metaKey: false, ctrlKey: false, shiftKey: false, altKey: false, defaultPrevented: false };

describe('opensOverlay', () => {
  it('opens on a plain click away from /breaks', () => {
    expect(opensOverlay(plain, '/learn/study-skills', true)).toBe(true);
  });
  it('lets new-tab and modifier clicks follow the link', () => {
    for (const key of ['metaKey', 'ctrlKey', 'shiftKey', 'altKey'] as const) {
      expect(opensOverlay({ ...plain, [key]: true }, '/', true)).toBe(false);
    }
    expect(opensOverlay({ ...plain, button: 1 }, '/', true)).toBe(false);
  });
  it('follows the link on /breaks, with no dialog support, or when already handled', () => {
    expect(opensOverlay(plain, '/breaks', true)).toBe(false);
    expect(opensOverlay(plain, '/breaks/', true)).toBe(false);
    expect(opensOverlay(plain, '/', false)).toBe(false);
    expect(opensOverlay({ ...plain, defaultPrevented: true }, '/', true)).toBe(false);
  });
});
