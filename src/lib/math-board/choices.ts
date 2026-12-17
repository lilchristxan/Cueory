/**
 * Multiple choice with cross-outs, for every question page (quiz, learn, test, is this safe?). A choice can be picked or
 * crossed out, never both: crossing out the picked one lets go of it, and picking a crossed-out one brings it back.
 * Keys: 1 to 4 pick; Shift + 1 to 4 cross out; Enter submits. Ported from the approved prototype's quiz logic.
 */

export interface ChoiceState {
  /** The picked choice, or -1. */
  pick: number;
  /** Indices crossed out. */
  struck: readonly number[];
  /** True once the student submitted (the answer is shown and choices lock). */
  submitted: boolean;
}

export const CHOICES_START: ChoiceState = { pick: -1, struck: [], submitted: false };

export function startChoices(struck: readonly number[] = []): ChoiceState {
  return { pick: -1, struck: [...struck], submitted: false };
}

export function pickChoice(s: ChoiceState, i: number): ChoiceState {
  if (s.submitted) return s;
  return { ...s, pick: i, struck: s.struck.filter((k) => k !== i) };
}

export function strikeChoice(s: ChoiceState, i: number): ChoiceState {
  if (s.submitted) return s;
  const crossed = s.struck.includes(i);
  return { ...s, struck: crossed ? s.struck.filter((k) => k !== i) : [...s.struck, i].sort(), pick: s.pick === i ? -1 : s.pick };
}

export function submitChoice(s: ChoiceState): ChoiceState {
  return s.pick >= 0 && !s.submitted ? { ...s, submitted: true } : s;
}

/** "don't know?": lock the question with no pick, so the answer is shown and it counts as a miss. */
export function giveUpChoice(s: ChoiceState): ChoiceState {
  return s.submitted ? s : { ...s, pick: -1, submitted: true };
}

export function resetChoices(s: ChoiceState): ChoiceState {
  void s;
  return { pick: -1, struck: [], submitted: false };
}

export type ChoiceVerdict = 'idle' | 'picked' | 'right' | 'wrong';

/** What to show for the whole question: nothing is judged before submit. */
export function verdict(s: ChoiceState, rightIndex: number): ChoiceVerdict {
  if (!s.submitted) return s.pick >= 0 ? 'picked' : 'idle';
  return s.pick === rightIndex ? 'right' : 'wrong';
}

export type KeyAction =
  | { kind: 'pick'; index: number }
  | { kind: 'strike'; index: number }
  | { kind: 'submit' };

/**
 * A keyboard event to an action. Uses `code` (Digit1...Digit4, Numpad1...) so Shift + 1 still means "1", not "!".
 * Keys typed into a field, or with Ctrl, Alt or Meta held, are never ours.
 */
export function actionFromKey(e: { key: string; code?: string; shiftKey?: boolean; ctrlKey?: boolean; altKey?: boolean; metaKey?: boolean }, count: number): KeyAction | null {
  if (e.ctrlKey || e.altKey || e.metaKey) return null;
  if (e.key === 'Enter') return { kind: 'submit' };
  const m = /^(?:Digit|Numpad)([1-9])$/.exec(e.code ?? '') ?? /^([1-9])$/.exec(e.key);
  if (!m) return null;
  const index = Number(m[1]) - 1;
  if (index >= count) return null;
  return e.shiftKey ? { kind: 'strike', index } : { kind: 'pick', index };
}

/** Applies a key action; returns the new state. */
export function applyAction(s: ChoiceState, a: KeyAction): ChoiceState {
  if (a.kind === 'pick') return pickChoice(s, a.index);
  if (a.kind === 'strike') return strikeChoice(s, a.index);
  return submitChoice(s);
}

/** True when the key target is somewhere the digits and Enter belong to (a text field, a select, an editable area). */
export function typingTarget(el: { tagName?: string; isContentEditable?: boolean } | null): boolean {
  if (!el) return false;
  const t = (el.tagName ?? '').toUpperCase();
  return t === 'INPUT' || t === 'TEXTAREA' || t === 'SELECT' || !!el.isContentEditable;
}
