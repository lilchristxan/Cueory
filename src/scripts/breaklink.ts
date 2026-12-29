/**
 * Pure rules for the "break idea" link (the glove note). A plain click opens the drum over the current page; anything
 * else (new-tab clicks, modifier keys, a non-primary button, the /breaks page itself, a browser that cannot show a
 * modal dialog) keeps the normal link to /breaks.
 */
export interface LinkClick {
  button: number;
  metaKey: boolean;
  ctrlKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
  defaultPrevented: boolean;
}

export function opensOverlay(click: LinkClick, pathname: string, canShowModal: boolean): boolean {
  if (!canShowModal || click.defaultPrevented || click.button !== 0) return false;
  if (click.metaKey || click.ctrlKey || click.shiftKey || click.altKey) return false;
  return pathname !== '/breaks' && pathname !== '/breaks/';
}
