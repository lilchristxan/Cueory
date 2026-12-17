/**
 * Colours for the videos come from the site's design tokens, read by name from src/styles/tokens.css at render time.
 * Nothing in video/ types a colour value: the Evening palette is the first dark block in that file (the one the site
 * uses when the device is in dark mode), and the copper accents are the :root values.
 */

export type TokenMap = Record<string, string>;

/** Every `--name: value;` pair in a block of CSS, comments removed. */
export function declarations(css: string): TokenMap {
  const clean = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const out: TokenMap = {};
  for (const m of clean.matchAll(/(--[a-z0-9-]+)\s*:\s*([^;{}]+);/gi)) out[m[1]] = m[2].trim();
  return out;
}

/** The text between the braces that open at `from`, or an empty string. */
function blockAt(css: string, from: number): string {
  const open = css.indexOf('{', from);
  if (open < 0) return '';
  let depth = 0;
  for (let i = open; i < css.length; i++) {
    if (css[i] === '{') depth++;
    else if (css[i] === '}' && --depth === 0) return css.slice(open + 1, i);
  }
  return '';
}

/** Resolve `var(--x)` references against the map (one level of nesting is all the palette uses). */
export function resolve(value: string, map: TokenMap, depth = 0): string {
  return value.replace(/var\((--[a-z0-9-]+)\)/gi, (_, name: string) => {
    const next = map[name];
    if (next === undefined || depth > 5) throw new Error(`token ${name} is not defined`);
    return resolve(next, map, depth + 1);
  });
}

/** The Evening palette, with the same copper tokens Daytime uses, every value resolved to a plain colour. */
export function eveningTokens(css: string): TokenMap {
  const base = declarations(blockAt(css, css.indexOf(':root {')));
  const dark = css.indexOf('@media (prefers-color-scheme: dark)');
  if (dark < 0) throw new Error('tokens.css has no Evening block');
  const media = blockAt(css, dark);
  const evening = declarations(blockAt(media, media.indexOf(':root')));
  const merged = { ...base, ...evening };
  const out: TokenMap = {};
  for (const name of Object.keys(merged)) {
    try { out[name] = resolve(merged[name], merged); } catch { /* a token that cannot resolve is not needed here */ }
  }
  return out;
}

/** The colours a board uses, by role. Throws if the tokens file no longer has one of them. */
export interface BoardColours {
  board: string;
  panel: string;
  ink: string;
  soft: string;
  line: string;
  unknown: string;
  units: string;
}

export function boardColours(css: string): BoardColours {
  const t = eveningTokens(css);
  const need = (name: string) => {
    const v = t[name];
    if (!v) throw new Error(`tokens.css is missing ${name}`);
    return v;
  };
  return {
    board: need('--color-page'),
    panel: need('--color-surface'),
    ink: need('--color-ink'),
    soft: need('--color-ink-soft'),
    line: need('--color-line'),
    unknown: need('--color-copper'),
    units: need('--color-copper-glow'),
  };
}
