/**
 * W16 (#1545): keep the footer preference (data-theme) separate from
 * the home document's rendered ink (data-sky-ink). The palette selectors
 * use the latter only when the home sky has supplied a state.
 */
import { applyChoice, isThemeChoice, type ThemeChoice } from './theme';
import type { SkyState } from './sky/types';

export const SKY_THEME_CHANGE_EVENT = 'cueory:sky-theme-change';

type Root = Pick<HTMLElement, 'dataset'> & Partial<Pick<HTMLElement, 'ownerDocument'>>;

/** Read the requested pin, never the effective palette. */
export function readSkyThemeChoice(root: Root): ThemeChoice {
  const choice = root.dataset.theme;
  return isThemeChoice(choice) ? choice : 'device';
}

/** Keep browser chrome in step with the actual palette on the home page. */
function syncSkyThemeColor(root: Root): void {
  const doc = root.ownerDocument;
  const page = doc?.defaultView?.getComputedStyle(doc.documentElement).getPropertyValue('--color-page').trim();
  if (!page) return;
  for (const meta of doc!.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')) meta.content = page;
}

/** Called by the home mount for both the canvas and the still fallback. */
export function applySkyInk(root: Root, state: Pick<SkyState, 'ink'>): void {
  if (root.dataset.skyInk === state.ink) return;
  // Cancel palette interpolation for this update only. Otherwise the
  // foreground and its backing converge to nearly the same luminance.
  root.dataset.skyInkSwap = '';
  try {
    const element = root.ownerDocument?.documentElement;
    // Flush the old state with transitions disabled, then the new state.
    // The stage photo's decorative opacity transition is exempt in CSS.
    if (element) void element.offsetHeight;
    root.dataset.skyInk = state.ink;
    if (element) void element.offsetHeight;
    syncSkyThemeColor(root);
  } finally {
    delete root.dataset.skyInkSwap;
  }
}

/** Save the requested pin to the normal DOM attribute and notify the sky clock. */
export function publishSkyThemeChoice(
  root: Root & Pick<HTMLElement, 'dispatchEvent'>,
  choice: ThemeChoice,
): void {
  applyChoice(root, choice);
  root.dispatchEvent(new CustomEvent<ThemeChoice>(SKY_THEME_CHANGE_EVENT, { detail: choice }));
}


/** Home-only bridge: the existing footer first saves the ordinary theme,
 * then its bubbling change event reaches the document root. Keeping the
 * bridge out of ThemePicker.astro preserves every non-home JS budget. */
export function connectSkyThemePicker(root: HTMLElement): () => void {
  const doc = root.ownerDocument;
  const sync = () => {
    if (root.dataset.skyInk !== undefined) syncSkyThemeColor(root);
  };
  const onChange = (event: Event) => {
    const input = event.target;
    if (!(input instanceof HTMLInputElement) ||
        !input.matches('[data-theme-picker] input[name="theme"]') ||
        !isThemeChoice(input.value)) return;
    publishSkyThemeChoice(root, input.value);
    // The ordinary picker may have restored the device browser-bar color.
    // The clock listener runs synchronously, even if the ink stays the same.
    sync();
  };
  root.addEventListener('change', onChange);
  sync();
  doc.addEventListener('DOMContentLoaded', sync, { once: true });
  return () => {
    root.removeEventListener('change', onChange);
    doc.removeEventListener('DOMContentLoaded', sync);
  };
}
