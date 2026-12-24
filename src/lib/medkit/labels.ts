/**
 * Drug labels for the medication kit: pure helpers behind DrugLabel and MedContainer (src/islands/medkit/). Every label
 * is made up; the barcode is decorative and never a real scannable symbol.
 */
import type { DoseUnit, DrugLabelData, LabelBand, LabelField, LabelMark } from './types';

/** Format a number the way labels print it: thousands separators, no trailing zeros. */
export function labelNumber(n: number): string {
  return n.toLocaleString('en-US', { maximumFractionDigits: 3 });
}

function amountText(value: number, unit: DoseUnit): string {
  return `${labelNumber(value)} ${unit}`;
}

/** The side-panel sentence: "Each mL contains samplamide 5,000 units." */
export function eachContains(label: DrugLabelData): string {
  const per = label.per.value === 1 ? label.per.unit : `${labelNumber(label.per.value)} ${label.per.unit}`;
  return `Each ${per} contains ${label.generic} ${amountText(label.amount.value, label.amount.unit)}.`;
}

/** How a mark is printed. Boxed marks are drawn inside a ruled box on the front panel. */
export function markText(mark: LabelMark): { text: string; boxed: boolean } {
  switch (mark) {
    case 'rx-only': return { text: 'Rx only', boxed: false };
    case 'extended-release': return { text: 'EXTENDED-RELEASE', boxed: true };
    case 'high-alert': return { text: 'HIGH ALERT', boxed: true };
    case 'single-dose': return { text: 'Single-dose vial. Discard unused portion.', boxed: false };
    case 'multi-dose': return { text: 'Multiple-dose vial', boxed: false };
    case 'refrigerate': return { text: 'Refrigerate', boxed: false };
    case 'do-not-crush': return { text: 'Do not crush or split.', boxed: false };
  }
}

/** The marks printed as boxed tags on the front, and the ones printed as small-print lines. Rx only is drawn apart. */
export function splitMarks(marks: LabelMark[]): { boxed: string[]; lines: string[] } {
  const boxed: string[] = [];
  const lines: string[] = [];
  for (const m of marks) {
    if (m === 'rx-only') continue;
    const t = markText(m);
    (t.boxed ? boxed : lines).push(t.text);
  }
  return { boxed, lines };
}

/** Rough advance width of one character, in em, for the system font stacks the labels use. */
export const EM = { cond: 0.56, bold: 0.6, regular: 0.54, mono: 0.62, caps: 0.74 } as const;

/**
 * Font size that fits `text` in `maxWidth` (same units as the SVG), from its character count. Never above `maxSize`;
 * when even `minSize` would overflow, `squeeze` is true and the caller sets textLength so the text can never spill.
 */
export function fitText(text: string, maxWidth: number, maxSize: number, minSize = 8, em: number = EM.bold): { size: number; squeeze: boolean } {
  const len = Math.max(1, text.length);
  const ideal = maxWidth / (len * em);
  const size = Math.floor(Math.min(maxSize, Math.max(minSize, ideal)) * 2) / 2;
  return { size, squeeze: len * em * size > maxWidth };
}

/** Estimated printed width of `text` at `size`. */
export function textWidth(text: string, size: number, em: number = EM.bold): number {
  return text.length * em * size;
}

/** Break small print into lines of at most `maxChars` characters, on spaces. */
export function wrapText(text: string, maxChars: number): string[] {
  const lines: string[] = [];
  let line = '';
  for (const word of text.split(/\s+/).filter(Boolean)) {
    if (!line) line = word;
    else if (line.length + 1 + word.length <= maxChars) line += ` ${word}`;
    else { lines.push(line); line = word; }
  }
  if (line) lines.push(line);
  return lines;
}

/**
 * Decorative barcode bars from the NDC digits. A made-up 7-module code per digit between guard bars: deterministic,
 * printed-looking, and deliberately not any real symbology, so it can never scan as a product.
 */
export function barcodeBars(ndc: string): { bars: Array<{ x: number; w: number }>; modules: number } {
  const digits = ndc.replace(/\D/g, '').split('').map(Number);
  const bits: number[] = [1, 0, 1];
  digits.forEach((d, i) => {
    let code = ((d + 3) * 29 + i * 13) % 127;
    if (code === 0 || code === 127) code = 0b0110010;
    for (let b = 6; b >= 0; b--) bits.push((code >> b) & 1);
    if (i === Math.floor(digits.length / 2) - 1) bits.push(0, 1, 0, 1, 0);
  });
  bits.push(1, 0, 1);
  const bars: Array<{ x: number; w: number }> = [];
  let i = 0;
  while (i < bits.length) {
    if (bits[i] === 1) {
      let j = i;
      while (j < bits.length && bits[j] === 1) j++;
      bars.push({ x: i, w: j - i });
      i = j;
    } else i++;
  }
  return { bars, modules: bits.length };
}

/** The homepage carousel vial whose cap colour suits each band (files in public/vials/v2/). */
export const VIAL_BY_BAND: Record<LabelBand, string> = {
  blue: 'matching',
  green: 'flashcards',
  purple: 'label-it',
  red: 'level-test',
  orange: 'learn-mode',
  teal: 'adaptive-quiz',
  grey: 'fill-in',
};

export function vialPicture(band: LabelBand): string {
  return `/vials/v2/vial-${VIAL_BY_BAND[band]}.webp`;
}

/** The vial photographs are 912 × 1980 with a blank label area from 13% to 87% of the width and 31% to 86% of the height. */
export const VIAL_PHOTO = { w: 912, h: 1980, label: { x: 119, y: 614, w: 674, h: 1089 } } as const;

export const FIELD_NAMES: Record<LabelField, string> = {
  drug: 'Drug name',
  strength: 'Strength',
  form: 'Dosage form',
  route: 'Route',
  exp: 'Expiration date',
};

/** The five parts a student can tap, with the text printed for each. */
export function labelFields(label: DrugLabelData): Array<{ field: LabelField; name: string; text: string }> {
  const strength = label.strengthNote ? `${label.strength} ${label.strengthNote}` : label.strength;
  const rows: Array<[LabelField, string]> = [
    ['drug', label.generic],
    ['strength', strength],
    ['form', label.form],
    ['route', label.route],
    ['exp', label.exp],
  ];
  return rows.map(([field, text]) => ({ field, name: FIELD_NAMES[field], text }));
}

/** The aria-label for one pickable part: "Strength: 250 mg/5 mL". */
export function fieldSpoken(label: DrugLabelData, field: LabelField): string {
  const f = labelFields(label).find((r) => r.field === field);
  return f ? `${f.name}: ${f.text}` : FIELD_NAMES[field];
}

/** A whole label read aloud: "samplamide Injection, 5,000 units per mL, 1 mL single-dose vial, expires 03/2028". */
export function labelSpoken(label: DrugLabelData): string {
  const strength = label.strength.replace(/\s*\/\s*/g, ' per ');
  const expiry = label.exp ? `, expires ${label.exp}` : '';
  return `${label.generic} ${label.form}, ${strength}, ${label.contents}${expiry}`;
}

export const CONTAINER_NAMES = { vial: 'Vial', bottle: 'Bottle', blister: 'Blister card' } as const;
