/** The med math course map for the adaptive guide, read at build time from blocks-v4.csv (not shipped to the browser). */
import { parseRows } from '../../scripts/check-batch/csv';
import type { MapUnit } from '../islands/lessonmap';

/** The map's units for med math, from blocks-v4.csv: one unit per MM module, one topic of its lessons. Lowercase ids. */
export function mathUnitsFromCsv(csv: string): MapUnit[] {
  const units: MapUnit[] = [];
  parseRows(csv).slice(1).forEach((fields, index) => {
    const [, , module = '', moduleTitle = '', block = '', title = '', , , , retired = ''] = fields.map((f) => f.trim());
    if (!/^MM\d$/.test(module) || !/^MM\d-L\d{2}$/.test(block) || retired === 'True') return;
    const unitId = module.toLowerCase();
    let unit = units.find((u) => u.id === unitId);
    if (!unit) {
      unit = { id: unitId, title: moduleTitle, topics: [{ id: unitId, title: moduleTitle, lessons: [] }] };
      units.push(unit);
    }
    unit.topics[0]!.lessons.push({ lesson_id: block.toLowerCase(), title, row: index + 2 });
  });
  return units;
}
