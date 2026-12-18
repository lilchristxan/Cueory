import '../../styles/notebook-autosave.css';
import type { ReactNode } from 'react';
import type { SaveStatus as Status } from './autosave';

const labels: Record<Status, string> = { saved: 'Saved', saving: 'Saving', unsaved: 'Not saved' };

/** A cloud for each state, so the meaning never rests on colour: a tick (saved), an arrow up (saving), a slash (not saved). */
const marks: Record<Status, ReactNode> = {
  saved: <path d="M9.5 13.5l2 2 3.5-4" />,
  saving: <path d="M12 16v-5M9.5 13l2.5-2.5 2.5 2.5" />,
  unsaved: <path d="M4 4l16 16" />,
};

/** The quiet save indicator in the header: an icon with a name for screen readers and a hover label, and nothing else. */
export function SaveStatus({ status }: { status: Status }) {
  const label = labels[status];
  return (
    <span className="nb-save-status" role="img" aria-label={label} title={label} data-status={status}>
      <svg aria-hidden="true" focusable="false" width={20} height={20} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="nb-icon">
        <path d="M7 18h10.5a4 4 0 0 0 .6-7.95A6 6 0 0 0 6.6 9.2 4.5 4.5 0 0 0 7 18z" />
        {marks[status]}
      </svg>
    </span>
  );
}
