/**
 * Cross-out for multiple-choice options (the nursing-exam habit of striking out answers you have ruled out).
 * Pure logic, no React: the question islands keep a set of crossed-out option ids and use these helpers.
 *
 * Keys: 1 to 9 pick the option in that position; Shift+1 to Shift+9 cross it out (or bring it back).
 * Picking an option clears its cross-out, so a choice you commit to is never shown struck through.
 */

export type CrossedOut = ReadonlySet<string>;

export const NO_CROSS_OUTS: CrossedOut = new Set<string>();

/** Strike out an option, or bring it back if it is already struck out. */
export function toggleCrossOut<Id>(crossed: ReadonlySet<Id>, id: Id): ReadonlySet<Id> {
  const next = new Set(crossed);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  return next;
}

/** Picking an option clears its cross-out. Returns the same set when there is nothing to clear. */
export function clearCrossOut<Id>(crossed: ReadonlySet<Id>, id: Id): ReadonlySet<Id> {
  if (!crossed.has(id)) return crossed;
  const next = new Set(crossed);
  next.delete(id);
  return next;
}

/** Keep only ids that are still options (a new question never inherits an old question's strike-outs). */
export function keepCrossOuts(crossed: CrossedOut, optionIds: readonly string[]): CrossedOut {
  const valid = new Set(optionIds);
  const kept = [...crossed].filter((id) => valid.has(id));
  return kept.length === crossed.size ? crossed : new Set(kept);
}

export type ChoiceKey = { kind: 'pick' | 'cross'; index: number };

/** The parts of a keyboard event the shortcut needs (so tests need no DOM). */
export interface KeyLike {
  code?: string;
  key?: string;
  shiftKey?: boolean;
  ctrlKey?: boolean;
  altKey?: boolean;
  metaKey?: boolean;
}

/**
 * Which option a key press means, as a zero-based position, or null. `code` is used first because Shift+1 types "!"
 * in `key`. Anything with Ctrl, Alt or Meta is left to the browser.
 */
export function choiceKey(event: KeyLike, optionCount: number): ChoiceKey | null {
  if (event.ctrlKey || event.altKey || event.metaKey) return null;
  const fromCode = /^(?:Digit|Numpad)([1-9])$/.exec(event.code ?? '');
  const fromKey = event.shiftKey ? null : /^([1-9])$/.exec(event.key ?? '');
  const digit = fromCode?.[1] ?? fromKey?.[1];
  if (!digit) return null;
  const index = Number(digit) - 1;
  if (index >= optionCount) return null;
  return { kind: event.shiftKey ? 'cross' : 'pick', index };
}

/** The aria-keyshortcuts value of the cross-out button of the option at `index` (zero-based), or undefined past 9. */
export function crossShortcut(index: number): string | undefined {
  return index >= 0 && index < 9 ? `Shift+${index + 1}` : undefined;
}

/** The aria-keyshortcuts value for picking the option at `index`. */
export function pickShortcut(index: number): string | undefined {
  return index >= 0 && index < 9 ? String(index + 1) : undefined;
}

/** True when a key press came from somewhere typing happens, so the digits must stay typing. */
export function isTypingTarget(target: { tagName?: string; isContentEditable?: boolean; type?: string } | null): boolean {
  if (!target) return false;
  const tag = (target.tagName ?? '').toUpperCase();
  if (tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (tag === 'INPUT') return !['radio', 'checkbox', 'button', 'submit'].includes((target.type ?? 'text').toLowerCase());
  return target.isContentEditable === true;
}
