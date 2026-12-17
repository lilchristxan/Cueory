/**
 * The "share cueory" button on /support. Where the browser has the share sheet it opens that; otherwise the address is
 * copied and a short polite status says so. Plain logic, so it can be unit tested without a browser.
 */

export type ShareOutcome = 'shared' | 'cancelled' | 'copied' | 'failed';

export interface ShareData {
  title: string;
  url: string;
}

/** The parts of `navigator` this needs, so tests can pass a stand-in. */
export interface ShareNavigator {
  share?: (data: ShareData) => Promise<void>;
  clipboard?: { writeText: (text: string) => Promise<void> };
}

export const COPIED_MESSAGE = 'link copied';

/** What to tell the visitor. The share sheet confirms for itself, and a cancelled sheet needs no words. */
export function statusFor(outcome: ShareOutcome, url: string): string {
  if (outcome === 'copied') return COPIED_MESSAGE;
  if (outcome === 'failed') {
    const address = url.replace(/^https?:\/\//, '').replace(/\/$/, '');
    return `couldn't copy the link. you can copy ${address} from your address bar.`;
  }
  return '';
}

export async function shareSite(nav: ShareNavigator, data: ShareData): Promise<ShareOutcome> {
  if (typeof nav.share === 'function') {
    try {
      await nav.share(data);
      return 'shared';
    } catch (error) {
      // Closing the share sheet is a choice, not a failure: say nothing and do not copy behind their back.
      if (error instanceof Error && error.name === 'AbortError') return 'cancelled';
      // Any other refusal falls through to copying the address.
    }
  }
  if (nav.clipboard && typeof nav.clipboard.writeText === 'function') {
    try {
      await nav.clipboard.writeText(data.url);
      return 'copied';
    } catch {
      return 'failed';
    }
  }
  return 'failed';
}

/** Wires every `[data-share-button]` under `root`; the words go into the `[data-share-status]` live region beside it. */
export function initSupportShare(root: ParentNode, nav: ShareNavigator): void {
  for (const button of root.querySelectorAll<HTMLButtonElement>('[data-share-button]')) {
    const status = root.querySelector<HTMLElement>('[data-share-status]');
    const data: ShareData = {
      title: button.dataset.shareTitle ?? '',
      url: button.dataset.shareUrl ?? '',
    };
    button.addEventListener('click', async () => {
      const outcome = await shareSite(nav, data);
      if (status) status.textContent = statusFor(outcome, data.url);
    });
  }
}
