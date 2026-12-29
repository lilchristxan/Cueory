/**
 * The files the export side of the dialog offers for one tool, each with what it leaves out, worked out before anything is
 * downloaded (docs/proposals/one-study-app.md, sections 3.4 and 3.6).
 */
import { exportCsv } from './csv';
import { FILE_EXTENSION, MAX_FILE_BYTES, serialize } from './json';
import { EMBEDDED, isEmbedded } from './picture';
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

function fitJsonSize(set: ReturnType<ReturnType<typeof toolFor>['toSet']>['set']): { text: string; leftOut: string[] } {
  const encoder = new TextEncoder();
  let current = set;
  let text = serialize(current);
  const leftOut: string[] = [];
  while (encoder.encode(text).length > MAX_FILE_BYTES) {
    let dropIndex = -1;
    for (let i = current.assets.length - 1; i >= 0; i -= 1) {
      if (isEmbedded(current.assets[i]!.path)) {
        dropIndex = i;
        break;
      }
    }
    if (dropIndex < 0) break;
    const dropped = current.assets[dropIndex]!;
    const nextAssets = current.assets.filter((_, idx) => idx !== dropIndex);
    const nextItems = current.items.map((item) => {
      if ('image' in item && item.image === dropped.id) {
        const { text: label, detail } = previewOf(item);
        leftOut.unshift(label.trim() || detail?.trim() || 'Untitled');
        const { image: _dropped, ...rest } = item;
        return rest;
      }
      return item;
    });
    current = { ...current, assets: nextAssets, items: nextItems };
    text = serialize(current);
  }
  return { text, leftOut };
}

export function exportFiles<M extends Mode>(mode: M, native: Natives[M], info: NewSet): ExportFile[] {
  const tool = toolFor(mode);
  const { set, pictures, picturesOverCap, leftOut } = tool.toSet(native, info);
  const base = slug(realTitle(set.title)) || tool.untitled;
  const count = tool.count(native);
  const nothing = count === 0 ? ['There is nothing to export yet.'] : [];
  const lost = (some: number) => (some ? [`Not exported: ${some} ${some === 1 ? 'picture' : 'pictures'}.`] : []);
  const lostPictures = lost(pictures);
  const overCapNote = picturesOverCap?.length
    ? [`Pictures left out (over the ${EMBEDDED.perSet}-picture limit): ${picturesOverCap.join(', ')}.`]
    : [];

  // A set with an unfinished item cannot be opened again, so it is not written: the older file still can be.
  const unfinished = nothing.length > 0 ? [] : validate(set).filter(({ level }) => level === 'error').map(({ path, message }) => {
    const item = set.items[Number(/^items\[(\d+)\]/.exec(path)?.[1] ?? -1)];
    if (!item) return inWords(message);
    const { text, detail } = previewOf(item);
    return `${text.trim() || detail?.trim() || 'Untitled'}: ${inWords(message)}`;
  });
  const blocked = [...nothing, ...unfinished];

  const fitted = blocked.length ? { text: '', leftOut: [] } : fitJsonSize(set);
  const sizeNote = fitted.leftOut.length
    ? [`Pictures left out (over the 8 MB file limit): ${fitted.leftOut.join(', ')}.`]
    : [];

  const files: ExportFile[] = [{
    id: 'json', name: 'Study set', filename: base + FILE_EXTENSION, mime: 'application/json;charset=utf-8',
    text: fitted.text, left: [...lostPictures, ...overCapNote, ...sizeNote, ...(leftOut ?? [])], blocked,
  }];
  if (mode !== 'notebook' && !tool.jsonOnly) {
    // `ext` only holds what the tool can say in another way: an empty title, or the lines counted below.
    const { ext: _ext, ...plain } = set;
    const { csv, notExported } = exportCsv(plain);
    const lines = mode === 'fill-in' ? count - set.items.length : 0;
    files.push({
      id: 'csv', name: 'CSV', filename: `${base}.csv`, mime: 'text/csv;charset=utf-8', text: `\uFEFF${csv}`, blocked,
      left: [...lost(pictures + (picturesOverCap?.length ?? 0)), ...(lines ? [`Not exported: ${lines} ${lines === 1 ? 'line' : 'lines'} without a blank that can be read.`] : []), ...notExported.lines],
    });
  }
  if (tool.older) {
    const older = tool.older(native);
    files.push({
      id: 'older', name: older.name, filename: `${base.endsWith(older.suffix) ? `${base}-older` : `${base}-${older.suffix}`}.${older.extension}`, mime: older.mime, text: older.text,
      left: older.left.length ? [`Not exported: ${older.left.join(', ')}.`] : [], blocked: mode === 'quiz' ? blocked : nothing,
    });
  }
  return files;
}
