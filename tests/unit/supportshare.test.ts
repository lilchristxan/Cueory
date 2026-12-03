import { describe, expect, it, vi } from 'vitest';
import { COPIED_MESSAGE, initSupportShare, shareSite, statusFor, type ShareNavigator } from '../../src/scripts/supportshare';

const data = { title: 'cueory', url: 'https://cueory.app' };

function abort(): Error {
  const error = new Error('cancelled');
  error.name = 'AbortError';
  return error;
}

describe('shareSite', () => {
  it('opens the share sheet with the title and the address when the browser has one', async () => {
    const share = vi.fn().mockResolvedValue(undefined);
    const writeText = vi.fn();
    expect(await shareSite({ share, clipboard: { writeText } }, data)).toBe('shared');
    expect(share).toHaveBeenCalledWith({ title: 'cueory', url: 'https://cueory.app' });
    expect(writeText).not.toHaveBeenCalled();
  });

  it('says nothing and copies nothing when the visitor closes the share sheet', async () => {
    const writeText = vi.fn();
    const nav: ShareNavigator = { share: vi.fn().mockRejectedValue(abort()), clipboard: { writeText } };
    expect(await shareSite(nav, data)).toBe('cancelled');
    expect(writeText).not.toHaveBeenCalled();
  });

  it('copies the address when there is no share sheet', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    expect(await shareSite({ clipboard: { writeText } }, data)).toBe('copied');
    expect(writeText).toHaveBeenCalledWith('https://cueory.app');
  });

  it('copies the address when the share sheet fails for another reason', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    const share = vi.fn().mockRejectedValue(new Error('not allowed'));
    expect(await shareSite({ share, clipboard: { writeText } }, data)).toBe('copied');
  });

  it('reports a failure when copying is refused or unavailable', async () => {
    expect(await shareSite({ clipboard: { writeText: vi.fn().mockRejectedValue(new Error('denied')) } }, data)).toBe('failed');
    expect(await shareSite({}, data)).toBe('failed');
  });
});

describe('statusFor', () => {
  it('says "link copied" after a copy and nothing after a share or a cancel', () => {
    expect(COPIED_MESSAGE).toBe('link copied');
    expect(statusFor('copied', data.url)).toBe('link copied');
    expect(statusFor('shared', data.url)).toBe('');
    expect(statusFor('cancelled', data.url)).toBe('');
  });

  it('names the address plainly when copying fails', () => {
    expect(statusFor('failed', 'https://cueory.app')).toBe("couldn't copy the link. you can copy cueory.app from your address bar.");
  });
});

describe('initSupportShare', () => {
  function page() {
    let click: () => Promise<void> = async () => {};
    const status = { textContent: 'old' };
    const button = {
      dataset: { shareTitle: 'cueory', shareUrl: 'https://cueory.app' },
      addEventListener: (type: string, handler: () => Promise<void>) => {
        if (type === 'click') click = handler;
      },
    };
    const root = {
      querySelectorAll: (selector: string) => (selector === '[data-share-button]' ? [button] : []),
      querySelector: (selector: string) => (selector === '[data-share-status]' ? status : null),
    };
    return { root: root as unknown as ParentNode, status, press: () => click() };
  }

  it('shows "link copied" in the status after a click when it has to copy', async () => {
    const { root, status, press } = page();
    const writeText = vi.fn().mockResolvedValue(undefined);
    initSupportShare(root, { clipboard: { writeText } });
    await press();
    expect(writeText).toHaveBeenCalledWith('https://cueory.app');
    expect(status.textContent).toBe('link copied');
  });

  it('clears the status after a native share', async () => {
    const { root, status, press } = page();
    const share = vi.fn().mockResolvedValue(undefined);
    initSupportShare(root, { share });
    await press();
    expect(share).toHaveBeenCalledWith({ title: 'cueory', url: 'https://cueory.app' });
    expect(status.textContent).toBe('');
  });
});
