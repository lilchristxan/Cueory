/**
 * W16 (#1545): the home document's ink follows the rendered SkyState,
 * not the visitor's saved preference. The document root wraps the hero,
 * header, footer and overlays, and already selects the full brand palette
 * (including the paired wordmarks and photos) through data-theme.
 */
import { applyChoice, isThemeChoice, type ThemeChoice } from './theme';
import type { SkyState } from './sky/types';

export const SKY_THEME_CHANGE_EVENT = 'cueory:sky-theme-change';

type Root = Pick<HTMLElement, 'dataset'>;

/** Read the requested pin, never the effective palette after sky ink starts. */
export function readSkyThemeChoice(root: Root): ThemeChoice {
  const choice = root.dataset.skyThemeChoice ?? root.dataset.theme;
  return isThemeChoice(choice) ? choice : 'device';
}

/** Called by the home mount for both the canvas and the still fallback. */
export function applySkyInk(root: Root, state: Pick<SkyState, 'ink'>): void {
  if (root.dataset.skyThemeChoice === undefined) {
    root.dataset.skyThemeChoice = readSkyThemeChoice(root);
  }
  if (root.dataset.skyInk === state.ink) return;
  root.dataset.skyInk = state.ink;
  // Light ink is the Evening palette, dark ink the Daytime palette.
  applyChoice(root, state.ink === 'light' ? 'dark' : 'light');
}

/**
 * The footer sends the requested theme to the sky clock synchronously.
 * Before the sky is mounted (and on every other page), preserve the
 * ordinary theme behavior. The sky clock owns the astronomical pin rules.
 */
export function publishSkyThemeChoice(
  root: Root & Pick<HTMLElement, 'dispatchEvent'>,
  choice: ThemeChoice,
): void {
  if (root.dataset.skyInk !== undefined) {
    root.dataset.skyThemeChoice = choice;
  } else {
    applyChoice(root, choice);
  }
  root.dispatchEvent(new CustomEvent<ThemeChoice>(SKY_THEME_CHANGE_EVENT, { detail: choice }));
}
