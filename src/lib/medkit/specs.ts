/**
 * The syringes in the medication kit: what each one holds and how finely it is marked. The pictures
 * (src/islands/medkit/Syringe.tsx) and the case checks (src/lib/medkit/casestudy.ts) both read these numbers.
 */
import type { SyringeId, SyringeSpec } from './types';

export const SYRINGE_SPECS: Record<SyringeId, SyringeSpec> = {
  'tb-1ml': { id: 'tb-1ml', name: '1 mL', longName: '1 mL tuberculin syringe', capacity: 1, unit: 'mL', step: 0.01, numberEvery: 0.1, decimals: 2, kind: 'luer' },
  'std-3ml': { id: 'std-3ml', name: '3 mL', longName: '3 mL syringe', capacity: 3, unit: 'mL', step: 0.1, numberEvery: 0.5, decimals: 1, kind: 'luer' },
  'std-5ml': { id: 'std-5ml', name: '5 mL', longName: '5 mL syringe', capacity: 5, unit: 'mL', step: 0.2, numberEvery: 1, decimals: 1, kind: 'luer' },
  'std-10ml': { id: 'std-10ml', name: '10 mL', longName: '10 mL syringe', capacity: 10, unit: 'mL', step: 0.2, numberEvery: 1, decimals: 1, kind: 'luer' },
  'insulin-100u': { id: 'insulin-100u', name: '100 units', longName: '100-unit insulin syringe', capacity: 100, unit: 'units', step: 2, numberEvery: 10, decimals: 0, kind: 'insulin' },
  'insulin-50u': { id: 'insulin-50u', name: '50 units', longName: '50-unit insulin syringe', capacity: 50, unit: 'units', step: 1, numberEvery: 5, decimals: 0, kind: 'insulin' },
  'insulin-30u': { id: 'insulin-30u', name: '30 units', longName: '30-unit insulin syringe', capacity: 30, unit: 'units', step: 1, numberEvery: 5, decimals: 0, kind: 'insulin' },
};

export const SYRINGE_IDS = Object.keys(SYRINGE_SPECS) as SyringeId[];

/** How many graduations a reading is from empty (a whole number when the reading sits on a mark). */
export function stepsOf(spec: SyringeSpec, value: number): number {
  return value / spec.step;
}

/** Can this syringe hold the amount and measure it on a mark? */
export function measures(spec: SyringeSpec, value: number): boolean {
  if (value <= 0 || value > spec.capacity + 1e-9) return false;
  const steps = stepsOf(spec, value);
  return Math.abs(steps - Math.round(steps)) < 1e-6;
}

/** Snap a reading to the nearest mark, inside the barrel. */
export function snap(spec: SyringeSpec, value: number): number {
  const steps = Math.round(value / spec.step);
  const max = Math.round(spec.capacity / spec.step);
  return Number((Math.max(0, Math.min(max, steps)) * spec.step).toFixed(spec.decimals + 2));
}

/** A reading as text with its unit, for example "0.45 mL" or "12 units". */
export function readingText(spec: SyringeSpec, value: number): string {
  return `${value.toFixed(spec.decimals)} ${spec.unit}`;
}
