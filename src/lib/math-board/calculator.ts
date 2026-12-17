/**
 * The question page's calculator: a four-function calculator with brackets and percent. It only does the arithmetic; the
 * student still builds the setup. Ported from the approved prototype (`calc` and `key` in PADJS). Plain TypeScript.
 */

export interface CalcState {
  expr: string;
  /** The last result, as text. Empty until "=" is pressed. */
  res: string;
  err: boolean;
}

export const CALC_START: CalcState = { expr: '', res: '', err: false };

/** The keys, in the order the pad draws them: [id, what it types, spoken name]. "=" is last. */
export const CALC_KEYS: ReadonlyArray<readonly [id: string, face: string, name: string]> = [
  ['C', 'C', 'clear'], ['bk', '<', 'backspace'], ['lp', '(', 'open bracket'], ['rp', ')', 'close bracket'],
  ['n7', '7', '7'], ['n8', '8', '8'], ['n9', '9', '9'], ['div', '÷', 'divide'],
  ['n4', '4', '4'], ['n5', '5', '5'], ['n6', '6', '6'], ['mul', '×', 'multiply'],
  ['n1', '1', '1'], ['n2', '2', '2'], ['n3', '3', '3'], ['sub', '−', 'subtract'],
  ['n0', '0', '0'], ['dot', '.', 'decimal point'], ['pct', '%', 'percent'], ['add', '+', 'add'],
];

/** The character each key id types. */
export const KEY_CHAR: Record<string, string> = Object.fromEntries([...CALC_KEYS.map(([id, face]) => [id, face]), ['eq', '=']]);

/** Evaluates an expression typed with + − × ÷ ( ) and %. Throws Error('entry') for anything that is not a valid sum. */
export function calcEval(x: string): number {
  const t = x.match(/\d+\.?\d*|\.\d+|[+−×÷()%]/g);
  if (!t || t.join('') !== x) throw new Error('entry');
  const pr: Record<string, number> = { '+': 1, '−': 1, '×': 2, '÷': 2 };
  const out: number[] = [];
  const ops: string[] = [];
  const apply = () => {
    const o = ops.pop();
    const b = out.pop();
    const a = out.pop();
    if (a === undefined || b === undefined) throw new Error('entry');
    out.push(o === '+' ? a + b : o === '−' ? a - b : o === '×' ? a * b : a / b);
  };
  let prev: string | null = null;
  for (const k of t) {
    if (/[0-9.]/.test(k[0]!)) {
      if (prev === ')' || prev === '%') throw new Error('entry');
      out.push(parseFloat(k));
    } else if (k === '%') {
      if (!out.length) throw new Error('entry');
      out.push(out.pop()! / 100);
    } else if (k === '(') ops.push(k);
    else if (k === ')') {
      while (ops.length && ops[ops.length - 1] !== '(') apply();
      if (!ops.length) throw new Error('entry');
      ops.pop();
    } else {
      if (prev === null || prev === '(') {
        if (k === '−' || k === '+') out.push(0);
        else throw new Error('entry');
      } else if (pr[prev]) throw new Error('entry');
      while (ops.length && (pr[ops[ops.length - 1]!] ?? 0) >= pr[k]!) apply();
      ops.push(k);
    }
    prev = k;
  }
  while (ops.length) {
    if (ops[ops.length - 1] === '(') throw new Error('entry');
    apply();
  }
  if (out.length !== 1 || !Number.isFinite(out[0])) throw new Error('entry');
  return out[0]!;
}

/** Presses one key (by the character it types: a digit, an operator, "C", "<" for backspace, or "="). */
export function calcKey(state: CalcState, k: string): CalcState {
  let x = state.expr;
  const res = state.res;
  if (k === 'C') return { expr: '', res: '', err: false };
  if (k === '<') return { expr: res !== '' ? '' : x.slice(0, -1), res: '', err: false };
  if (k === '=') {
    if (!x) return state;
    try {
      return { expr: x, res: String(Math.round(calcEval(x) * 1e6) / 1e6), err: false };
    } catch {
      return { expr: x, res: '', err: true };
    }
  }
  // After a result, a digit starts a new sum and an operator carries the result on.
  if (res !== '') x = /[0-9.(]/.test(k) ? '' : res.replace('-', '−');
  if (x.length > 26) return state;
  return { expr: x + k, res: '', err: false };
}

/** Puts thin spaces round the operators for reading: "500×5÷250" becomes "500 × 5 ÷ 250". */
export function showExpr(x: string): string {
  return x.replace(/([+−×÷])/g, ' $1 ');
}

/** The small line above the big number, and the big number itself. */
export function calcDisplay(s: CalcState): { top: string; main: string } {
  return {
    top: s.err ? 'check the entry' : s.res !== '' ? `${showExpr(s.expr)} =` : '',
    main: s.res !== '' ? s.res : s.expr ? showExpr(s.expr) : '0',
  };
}

/** A physical keyboard key to the character the calculator takes, or null. */
export function keyboardToCalc(key: string): string | null {
  if (/^[0-9.()%+]$/.test(key)) return key;
  if (key === '-') return '−';
  if (key === '*' || key === 'x') return '×';
  if (key === '/') return '÷';
  if (key === 'Enter' || key === '=') return '=';
  if (key === 'Backspace') return '<';
  if (key === 'Escape' || key === 'c' || key === 'C') return 'C';
  return null;
}
