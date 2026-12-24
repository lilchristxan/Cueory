import { CSV_HEADER, toCsv } from '../../islands/fillin/csv';
import { serializeLine, type Line } from '../../islands/fillin/model';
import { GUARDED_HEADERS } from '../csv';
import { writeCsv } from '../csv-core';
import { guardCell, needsGuard } from './cells';

/** The fill-in CSV, guarded when it needs to be. */
export function fillInCsv(lines: readonly Line[]): string {
  const texts = lines.map(serializeLine);
  if (!texts.some(needsGuard)) return toCsv(lines);
  return writeCsv([[CSV_HEADER, GUARDED_HEADERS['fill-in']], ...texts.map((text) => [guardCell(text)])], { formulaGuard: false, finalLineBreak: true });
}
