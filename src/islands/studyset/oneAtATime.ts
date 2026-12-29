/**
 * The import and export dialog and the "Study this set as" switcher show their messages in the same place, so only one of
 * them is ever at work: whichever is opened last puts the other away.
 */
let current: (() => void) | undefined;

export function takeTurn(putAway: () => void): void {
  if (current !== putAway) current?.();
  current = putAway;
}
