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

/** "../../content/anatomy-function/heart.json" → "heart". */
export function functionFileKey(path: string): string | null {
  return /\/anatomy-function\/([a-z0-9-]+)\.json$/.exec(path)?.[1] ?? null;
}

/**
 * The files a build writes, by system key: every file where drafts may show; otherwise only approved files for
 * approved systems. The browser tests' fixture file only where drafts may show.
 */
export function functionFilesForBuild(
  files: Record<string, AnatomyFunctionFile>,
  approvedSystems: ReadonlySet<string>,
  drafts: boolean,
): Map<string, AnatomyFunctionFile> {
  const out = new Map<string, AnatomyFunctionFile>();
  for (const [path, file] of Object.entries(files)) {
    const key = functionFileKey(path);
    if (!key) continue;
    if (drafts || (key !== 'fixture' && file.status === 'approved' && approvedSystems.has(key))) out.set(key, file);
  }
  return out;
}

/** Where the build writes a system's file. */
export function functionUrl(systemKey: string): string | null {
  return /^[a-z0-9-]+$/.test(systemKey) ? `/preview/anatomy-function/${systemKey}.json` : null;
}

const cache = new Map<string, Promise<AnatomyFunctionMap>>();

/**
 * One system's function texts, fetched once; an empty map when this build wrote no file for it. A failed fetch is
 * forgotten, so the next selection tries again.
 */
export function loadAnatomyFunctions(systemKey: string, fetcher: typeof fetch = fetch): Promise<AnatomyFunctionMap> {
  let pending = cache.get(systemKey);
  if (!pending) {
    const url = functionUrl(systemKey);
    pending = url
      ? fetcher(url)
          .then((response) => (response.ok ? (response.json() as Promise<AnatomyFunctionFile>) : null))
          .then((file) => file?.functions ?? {})
          .catch(() => {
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
