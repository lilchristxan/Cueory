import { CSV_HEADER, toCsv } from '../../islands/fillin/csv';
import { serializeLine, type Line } from '../../islands/fillin/model';
import { writeCsv } from '../csv-core';
import { GUARDED, guardCell, needsGuard } from './cells';

/** The fill-in CSV, guarded when it needs to be. Light, so the tool's menu can write it without the study-set readers. */
export function fillInCsv(lines: readonly Line[]): string {
  const texts = lines.map(serializeLine);
  if (!texts.some(needsGuard)) return toCsv(lines);
  return writeCsv([[CSV_HEADER, GUARDED['fill-in']], ...texts.map((text) => [guardCell(text)])], { formulaGuard: false, finalLineBreak: true });
}
