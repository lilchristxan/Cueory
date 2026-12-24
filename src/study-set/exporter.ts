/**
 * The files the export side of the dialog offers for one tool, each with what it leaves out, worked out before anything is
 * downloaded (docs/proposals/one-study-app.md, sections 3.4 and 3.6).
 */
import { exportCsv } from './csv';
import { FILE_EXTENSION, serialize } from './json';
import { previewOf, realTitle, toolFor, type Mode, type Natives, type NewSet } from './tools';
import { inWords } from './importer';
import { validate } from './validate';

export interface ExportFile {
  id: 'json' | 'csv' | 'older';
  name: string;
  filename: string;
  mime: string;
  text: string;
  /** What the file leaves out, as whole sentences. */
  left: string[];
  /** Why it cannot be saved yet. Empty when it can. */
  blocked: string[];
}

const slug = (title: string): string => title.trim().toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 60).replace(/-+$/, '');

export function exportFiles<M extends Mode>(mode: M, native: Natives[M], info: NewSet): ExportFile[] {
  const tool = toolFor(mode);
  const { set, pictures } = tool.toSet(native, info);
  const base = slug(realTitle(set.title)) || tool.untitled;
  const count = tool.count(native);
  const nothing = count === 0 ? ['There is nothing to export yet.'] : [];
  const lostPictures = pictures ? [`Not exported: ${pictures} ${pictures === 1 ? 'picture' : 'pictures'}.`] : [];

  // A set with an unfinished item cannot be opened again, so it is not written: the older file still can be.
  const unfinished = nothing.length > 0 ? [] : validate(set).filter(({ level }) => level === 'error').map(({ path, message }) => {
    const item = set.items[Number(/^items\[(\d+)\]/.exec(path)?.[1] ?? -1)];
    if (!item) return inWords(message);
    const { text, detail } = previewOf(item);
    return `${text.trim() || detail?.trim() || 'Untitled'}: ${inWords(message)}`;
  });
  const blocked = [...nothing, ...unfinished];

  const files: ExportFile[] = [{
    id: 'json', name: 'Study set', filename: base + FILE_EXTENSION, mime: 'application/json;charset=utf-8',
    text: blocked.length ? '' : serialize(set), left: lostPictures, blocked,
  }];
  if (mode !== 'notebook') {
    // `ext` only holds what the tool can say in another way: an empty title, or the lines counted below.
    const { ext: _ext, ...plain } = set;
    const { csv, notExported } = exportCsv(plain);
    const lines = mode === 'fill-in' ? count - set.items.length : 0;
    files.push({
      id: 'csv', name: 'CSV', filename: `${base}.csv`, mime: 'text/csv;charset=utf-8', text: `\uFEFF${csv}`, blocked,
      left: [...lostPictures, ...(lines ? [`Not exported: ${lines} ${lines === 1 ? 'line' : 'lines'} without a blank that can be read.`] : []), ...notExported.lines],
    });
  }
  const older = tool.older(native);
  files.push({
    id: 'older', name: older.name, filename: `${base.endsWith(older.suffix) ? `${base}-older` : `${base}-${older.suffix}`}.${older.extension}`, mime: older.mime, text: older.text,
    left: older.left.length ? [`Not exported: ${older.left.join(', ')}.`] : [], blocked: mode === 'quiz' ? blocked : nothing,
  });
  return files;
}
