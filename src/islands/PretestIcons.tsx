/** The small shapes of the pre-test: each status has its own shape as well as its own words, so color is never the only signal. */
import type { PretestStatus } from '../math/pretest';

export function StatusIcon({ status }: { status: PretestStatus }) {
  return (
    <svg className="pt-icon" width="24" height="24" viewBox="0 0 24 24" aria-hidden="true" focusable="false" data-status-icon={status}>
      {status === 'known' && (
        <>
          <circle className="pt-icon-line" cx="12" cy="12" r="10" fill="none" strokeWidth="2" />
          <path className="pt-icon-line" d="M7.5 12.5l3 3 6-7" fill="none" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
        </>
      )}
      {status === 'gap' && (
        <>
          <path className="pt-icon-line" d="M12 2.5l10 17.5H2z" fill="none" strokeWidth="2" strokeLinejoin="round" />
          <path className="pt-icon-line" d="M12 9.5v5M12 17.2v.3" fill="none" strokeWidth="2.2" strokeLinecap="round" />
        </>
      )}
      {status === 'not-tested' && (
        <>
          <circle className="pt-icon-line" cx="12" cy="12" r="10" fill="none" strokeWidth="2" strokeDasharray="3 3" />
          <path className="pt-icon-line" d="M8 12h8" fill="none" strokeWidth="2.2" strokeLinecap="round" />
        </>
      )}
    </svg>
  );
}

/** The "Can skip" mark: a forward arrow with a bar, the usual shape for skipping ahead. */
export function SkipIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" focusable="false" data-skip-icon>
      <path d="M3 3.5l6 4.5-6 4.5z" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
      <path d="M12.5 3v10" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  );
}
