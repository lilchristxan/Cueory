/**
 * The flag dialog's event helpers (backdrop tap, Tab trap, keyboard-aware fit). Loaded with the report form the first time the
 * dialog opens, so the flag button on every page ships only the trigger and the dialog's frame.
 */
import { fitToVisualViewport } from './flagviewport';
export { fitToVisualViewport };

const FOCUSABLE = 'button:not([disabled]), a[href], input:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"])';

/** True when a pointer event landed on the dimmed area: the dialog itself is the target, but outside its box. */
export function onBackdrop(event: { target: EventTarget | null; currentTarget: Element; clientX: number; clientY: number }): boolean {
  const { left, right, top, bottom } = event.currentTarget.getBoundingClientRect();
  return event.target === event.currentTarget && (event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom);
}

/**
 * Keeps Tab inside the dialog: from the last stop it goes to the first, and Shift+Tab from the first goes to the last.
 * A radio group is one stop: its checked radio, or its first when none is checked.
 */
export function trapTab(event: { key: string; shiftKey: boolean; currentTarget: Element; preventDefault(): void }): void {
  if (event.key !== 'Tab') return;
  const all = [...event.currentTarget.querySelectorAll<HTMLInputElement>(FOCUSABLE)];
  const group = (el: HTMLInputElement) => all.filter(o => o.type === 'radio' && o.name === el.name);
  const stops = all.filter(el => el.type !== 'radio' || (group(el).find(o => o.checked) ?? group(el)[0]) === el);
  const last = stops.length - 1, at = stops.indexOf(document.activeElement as HTMLInputElement);
  const target = event.shiftKey && at === 0 ? last : !event.shiftKey && at === last ? 0 : -1;
  if (target < 0) return;
  event.preventDefault();
  stops[target]?.focus();
}
