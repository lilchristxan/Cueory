/**
 * Escape closes one layer at a time in every study tool. An open break window, or a break note while focus is in it, has
 * its own keys, so the tool leaves them alone. Otherwise the tool claims the key press and nothing else hears it.
 */
export function hasOverlayOnTop(doc: Pick<Document, 'querySelector' | 'activeElement'> = document): boolean {
  return Boolean(
    doc.querySelector('dialog[open]') ||
      doc.activeElement?.closest('[data-glove-note]'),
  );
}

export function claimEscape(
  event: Pick<KeyboardEvent, 'key' | 'preventDefault' | 'stopPropagation'>,
  doc: Pick<Document, 'querySelector' | 'activeElement'> = document,
): boolean {
  if (event.key !== 'Escape' || hasOverlayOnTop(doc)) return false;
  event.preventDefault();
  event.stopPropagation();
  return true;
}
