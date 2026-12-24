import { toCsv } from '../../islands/fillin/csv';
import { serializeLine, type Line } from '../../islands/fillin/model';
import { needsGuard } from './cells';

/** The fill-in CSV with the formula guard. Light, so the tool's menu can write it without loading the study-set readers. */
export const fillInCsv = (lines: readonly Line[]): string =>
  toCsv(lines.map((line) => (needsGuard(serializeLine(line)) ? { ...line, segs: [{ kind: 'text' as const, text: "'" }, ...line.segs] } : line)));
