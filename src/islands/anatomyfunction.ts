/**
 * The anatomy lab's "function" line (Christian, 2026-11-28): the high-yield physiological function of the selected
 * structure, shown on the inspector card under its name. The words live in content/anatomy-function/<system>.json,
 * one file per body system keyed by mesh id, each entry with the pages it was checked against. The files are loaded
 * only when the lab needs them, so they add nothing to the page until a structure is selected. Pure logic apart from
 * the loader, unit tested (tests/unit/anatomy-function.test.ts). Every word shown comes from the content files.
 */

export interface AnatomyFunction {
  /** One or two plain sentences: what the structure does. */
  text: string;
  /** The pages the text was checked against. */
  sources: string[];
}

export type AnatomyFunctionMap = Record<string, AnatomyFunction>;

/** A content file: its review label, a note on what it is, and the texts by mesh id. */
export interface AnatomyFunctionFile {
  status: string;
  about?: string;
  functions: AnatomyFunctionMap;
}

const files = import.meta.glob<AnatomyFunctionFile>('../../content/anatomy-function/*.json', { import: 'default' });

/** "../../content/anatomy-function/heart.json" → "heart". */
export function functionFileKey(path: string): string | null {
  return /\/anatomy-function\/([a-z0-9-]+)\.json$/.exec(path)?.[1] ?? null;
}

const loaders = new Map<string, () => Promise<AnatomyFunctionMap>>();
for (const [path, load] of Object.entries(files)) {
  const key = functionFileKey(path);
  if (key) loaders.set(key, () => load().then((file) => file.functions ?? {}));
}

const cache = new Map<string, Promise<AnatomyFunctionMap>>();

/** One system's function texts, loaded once; an empty map when the system has no file or the file fails to load. */
export function loadAnatomyFunctions(systemKey: string): Promise<AnatomyFunctionMap> {
  let pending = cache.get(systemKey);
  if (!pending) {
    const load = loaders.get(systemKey);
    pending = load
      ? load().catch(() => {
          cache.delete(systemKey);
          return {};
        })
      : Promise.resolve({});
    cache.set(systemKey, pending);
  }
  return pending;
}

/** The function of `id`, read from the maps loaded so far; null when there is none. */
export function functionFor(maps: ReadonlyMap<string, AnatomyFunctionMap>, systemKey: string, id: string): AnatomyFunction | null {
  const entry = maps.get(systemKey)?.[id];
  return entry && entry.text.trim() ? entry : null;
}

/** A source link's short name for its tooltip: the site's host without "www.", e.g. "ncbi.nlm.nih.gov". */
export function sourceHost(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return 'source';
  }
}
