import { useState, type ReactNode } from 'react';
import ErrorBoundary from '../ErrorBoundary';

interface Props {
  children: ReactNode;
  phone?: boolean;
  /** The control that opened the part, which takes focus back. */
  returnFocus?: { readonly current: HTMLElement | null };
  /** What to say instead of the usual words, when something was cleared. */
  onCrash?: () => string | undefined;
  /** Before another try. False means not now: the message stays. */
  onRetry?: () => boolean;
  onClose: () => void;
}

/**
 * Around the import and export dialog and the "Study this set as" switcher. When one of them fails, only that part goes:
 * the builder around it, and what the student wrote and has not saved, are untouched, so this never offers to reload. It
 * loads with the part it guards, so a page pays nothing for it until then.
 */
export function CrashGuard({ children, phone, returnFocus, onCrash, onRetry, onClose }: Props) {
  const [{ attempt, failed, words }, set] = useState({ attempt: 0, failed: false, words: '' });
  const crash = () => {
    set({ attempt, failed: true, words: onCrash?.() ?? 'Your work is still here.' });
    // After the render without the failed part. Its own clean-up gives focus back too, unless it failed before it was drawn.
    requestAnimationFrame(() => {
      if (!document.activeElement || document.activeElement === document.body) returnFocus?.current?.focus();
    });
  };
  if (!failed) return <ErrorBoundary key={attempt} fallback={null} onError={crash}>{children}</ErrorBoundary>;
  return (
    <div className="study-set-loading study-as-loading study-crash" data-phone={phone ? '' : undefined} role="alert" data-testid="study-crash">
      <p>Something went wrong. {words}</p>
      <button type="button" onClick={() => { if (onRetry?.() !== false) set({ attempt: attempt + 1, failed: false, words }); }}>Try again</button>
      <button type="button" onClick={() => { onClose(); returnFocus?.current?.focus(); }}>Close</button>
    </div>
  );
}
