interface Props {
  phone?: boolean;
  onRetry: () => void;
  onClose: () => void;
}

/**
 * Shown after the import and export dialog, or the "Study this set as" switcher, failed and was taken off the page. The
 * builder around it, and what the student wrote, are untouched, so it never offers to reload.
 */
export function CrashNote({ phone, onRetry, onClose }: Props) {
  return (
    <div className="study-set-loading study-crash" data-phone={phone ? '' : undefined} role="alert" data-testid="study-crash">
      <p>Something went wrong. Your work is still here.</p>
      <button type="button" onClick={onRetry}>Try again</button>
      <button type="button" onClick={onClose}>Close</button>
    </div>
  );
}
