import { useEffect, useRef, useState } from 'react';
import {
  emptyProgress,
  exportProgress,
  forgetProgress,
  isEmptyProgress,
  localDay,
  migrateLegacyStars,
} from '../scripts/progress';
import { isEmptyAdaptive, readAdaptive } from '../scripts/adaptivestore';
import { readResume } from '../scripts/resume';
import { browserStorage } from '../scripts/storage';
import { connectExamPlans, isConnectFailure } from './examplansync';

interface Props {
  /** Deck ids, so "forget" also clears piles and stars kept for decks. */
  deckIds: string[];
}

const primaryButton = 'min-h-11 rounded-pill bg-button px-5 py-2.5 text-on-button hover:bg-button-hover';
const secondaryButton = 'min-h-11 rounded-pill border border-control px-5 py-2.5 text-ink';

/**
 * "download my progress" and "forget my progress on this device" (D-69), shown on the account page.
 * Moved here from /progress with the same behaviour. Nothing here is sent anywhere. Rendered only in the browser.
 */
export default function DeviceProgressData({ deckIds }: Props) {
  const [storage] = useState(browserStorage);
  const [progress, setProgress] = useState(() => migrateLegacyStars(storage));
  const [confirming, setConfirming] = useState(false);
  const [said, setSaid] = useState('');
  const [signedIn, setSignedIn] = useState(false);
  const forgetRef = useRef<HTMLButtonElement>(null);
  const confirmRef = useRef<HTMLButtonElement>(null);
  const saidRef = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    let live = true;
    void (async () => {
      const db = await connectExamPlans();
      if (db && !isConnectFailure(db) && live) setSignedIn(true);
    })();
    return () => {
      live = false;
    };
  }, []);

  // Studying in another tab changes what's saved. Read it again so the download and "forget" match what's kept.
  useEffect(() => {
    const refresh = () => setProgress(migrateLegacyStars(storage));
    const onVisible = () => document.visibilityState === 'visible' && refresh();
    window.addEventListener('storage', refresh);
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.removeEventListener('storage', refresh);
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [storage]);

  const download = () => {
    // Read what's saved right now, not what this page showed when it opened.
    const current = migrateLegacyStars(storage);
    setProgress(current);
    const blob = new Blob([exportProgress(current, localDay(new Date()), readAdaptive(storage))], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `cueory-progress-${localDay(new Date())}.json`;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    setSaid('your progress file is downloading.');
  };

  const forget = () => {
    const ok = forgetProgress(storage, deckIds);
    setConfirming(false);
    if (ok) setProgress(emptyProgress());
    setSaid(ok ? 'done. your progress is no longer saved on this device.' : 'this browser didn’t let cueory clear it. try clearing this site’s data in your browser settings.');
    // The forget button is disabled once nothing is left, so focus goes to the message instead.
    requestAnimationFrame(() => (ok ? saidRef : forgetRef).current?.focus());
  };

  if (!storage) {
    return (
      <section aria-labelledby="device-data-heading">
        <h2 id="device-data-heading" className="text-xl">privacy</h2>
        <p className="mt-3">this browser isn’t letting cueory save anything (a private window or strict settings), so nothing is kept here.</p>
      </section>
    );
  }

  // Download has nothing to export without saved progress, but forget also clears a saved study place (Codex on #221).
  // The answers kept for suggestions (cueory-adaptive) are progress too: they can be downloaded and forgotten.
  const noProgress = isEmptyProgress(progress) && isEmptyAdaptive(readAdaptive(storage));
  const empty = noProgress && readResume(storage) === null;

  return (
    <section aria-labelledby="device-data-heading">
      <h2 id="device-data-heading" className="text-xl">privacy</h2>
      <p className="mt-3 text-ink-soft">
        {signedIn
          ? 'all of this is saved in this browser. an exam date you set is also saved to your account.'
          : 'all of this is saved in this browser only. cueory never receives it.'}
      </p>
      <div className="mt-stack flex flex-wrap gap-3">
        <button type="button" onClick={download} disabled={noProgress} className={`${primaryButton} disabled:opacity-50`}>
          download my progress
        </button>
        {!confirming && (
          <button
            ref={forgetRef}
            type="button"
            disabled={empty}
            onClick={() => {
              setConfirming(true);
              setSaid('');
              requestAnimationFrame(() => confirmRef.current?.focus());
            }}
            className={`${secondaryButton} disabled:opacity-50`}
          >
            forget my progress on this device
          </button>
        )}
      </div>
      {confirming && (
        <div role="group" aria-labelledby="forget-question" className="mt-stack rounded-md border border-line bg-surface p-4">
          <p id="forget-question">
            forget your setup answers, piles, stars, which practice questions you got right or wrong and where you stopped studying on this device? this can’t be undone. your light or dark pick stays.
          </p>
          <div className="mt-3 flex flex-wrap gap-3">
            <button ref={confirmRef} type="button" onClick={forget} className={primaryButton}>
              yes, forget it
            </button>
            <button
              type="button"
              onClick={() => {
                setConfirming(false);
                requestAnimationFrame(() => forgetRef.current?.focus());
              }}
              className={secondaryButton}
            >
              keep it
            </button>
          </div>
        </div>
      )}
      <p ref={saidRef} tabIndex={-1} className="mt-stack" aria-live="polite">{said}</p>
    </section>
  );
}
