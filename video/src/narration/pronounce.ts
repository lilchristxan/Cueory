import type { BoardScene } from '../lib/scene.ts';

/**
 * A list check for the voice: words the synthetic voice is likely to get wrong. A line passes when it has none of the
 * risky shapes, or when it gives a respelling in `say`. This finds candidates for a human ear; it does not prove a
 * word is spoken right.
 */
const RISKY: { name: string; test: RegExp }[] = [
  { name: 'digits (spell numbers out in words)', test: /\d/ },
  { name: 'symbol read aloud unpredictably', test: /[×÷≈=+%/&@#]/ },
  { name: 'abbreviation in capitals', test: /\b[A-Z]{2,}\b/ },
  { name: 'unit abbreviation', test: /\b(mg|mcg|mL|kg|lb|hr|min|mm|cm)\b/ },
];

export interface Doubt { line: string; reason: string; word: string }

export function pronunciationDoubts(scene: BoardScene, known: string[] = []): Doubt[] {
  const ok = new Set(known.map(w => w.toLowerCase()));
  const out: Doubt[] = [];
  for (const step of scene.steps) {
    for (const line of step.lines) {
      const spoken = line.say ?? line.text;
      for (const r of RISKY) {
        const m = spoken.match(r.test);
        if (m && !ok.has(m[0].toLowerCase())) out.push({ line: line.id, reason: r.name, word: m[0] });
      }
    }
  }
  return out;
}
