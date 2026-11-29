/**
 * The anatomy lab's "function" line (Christian, 2026-11-28): the high-yield physiological function of the selected
 * structure, shown on the inspector card under its name. The words live in content/anatomy-function/<system>.json,
 * one file per body system keyed by mesh id, each entry with the pages it was checked against. The files are loaded
 * only when the lab needs them, so they add nothing to the page until a structure is selected. Pure logic apart from
 * the loader, unit tested (tests/unit/anatomy-function.test.ts). Every word shown comes from the content files.
 *
 * Citations (Christian, 2026-11-28): each entry also carries "cite", saying exactly where on a source page its facts
 * are stated and who checked that, and content/anatomy-function/sources.json holds one APA 7 reference per source
 * page. The build copies the references a system needs into its file, so the card can show them.
 */

/** Where an entry's facts are stated, and who confirmed it. Each checker adds its own record for the page it read. */
export interface AnatomyCite {
  /** One of the entry's sources. */
  url: string;
  /** The section heading, and the paragraph, table row or figure, where the fact is stated. */
  where: string;
  /** Who confirmed the page states the text's facts (e.g. "claude"), or "not-supported" when it does not. */
  verified: string;
  /** One line on what is missing, for a "not-supported" record. */
  note?: string;
  /** The page's APA 7 reference, filled in when the file is loaded. */
  apa7?: string;
}

export interface AnatomyFunction {
  /** One or two plain sentences: what the structure does. */
  text: string;
  /** The pages the text was checked against. */
  sources: string[];
  /** Where on those pages the facts are stated. */
  cite?: AnatomyCite[];
}

/** One source page in content/anatomy-function/sources.json. Titles that APA 7 sets in italics sit between asterisks. */
export interface AnatomySource {
  apa7: string;
  /** The day the page was opened and the reference built from it, YYYY-MM-DD. */
  checked: string;
}

export type AnatomySources = Record<string, AnatomySource>;

/** content/anatomy-function/sources.json: its review label, a note on what it is, and the references by page. */
export interface AnatomySourcesFile {
  status: string;
  about?: string;
  sources: AnatomySources;
}

/** The reference list's file name in content/anatomy-function/: not a body system. */
export const SOURCES_KEY = 'sources';

/** A cite record that says the page does not state the fact. */
export const NOT_SUPPORTED = 'not-supported';

export type AnatomyFunctionMap = Record<string, AnatomyFunction>;

/** A content file: its review label, a note on what it is, and the texts by mesh id. */
export interface AnatomyFunctionFile {
  status: string;
  about?: string;
  functions: AnatomyFunctionMap;
  /** APA 7 references by source page, for the pages this file's entries cite; written by the build. */
  references?: Record<string, string>;
}

/** "../../content/anatomy-function/heart.json" → "heart". */
export function functionFileKey(path: string): string | null {
  return /\/anatomy-function\/([a-z0-9-]+)\.json$/.exec(path)?.[1] ?? null;
}

/**
 * A system's file with the APA 7 references its entries cite, so the browser needs no second file. Pages cited only
 * by "not-supported" records are left out: the card never presents such a page as where a fact came from.
 */
export function withReferences(file: AnatomyFunctionFile, sources: AnatomySources): AnatomyFunctionFile {
  const references: Record<string, string> = {};
  for (const entry of Object.values(file.functions)) {
    for (const cite of entry.cite ?? []) {
      const apa7 = sources[cite.url]?.apa7?.trim();
      if (apa7 && cite.verified !== NOT_SUPPORTED) references[cite.url] = apa7;
    }
  }
  return Object.keys(references).length ? { ...file, references } : file;
}

/**
 * The files a build writes, by system key: every file where drafts may show; otherwise only approved files for
 * approved systems. The browser tests' fixture file only where drafts may show. The reference list (sources.json) is
 * never written on its own: each file carries the references it cites.
 */
export function functionFilesForBuild(
  files: Record<string, AnatomyFunctionFile | AnatomySourcesFile>,
  approvedSystems: ReadonlySet<string>,
  drafts: boolean,
): Map<string, AnatomyFunctionFile> {
  const out = new Map<string, AnatomyFunctionFile>();
  let sources: AnatomySources = {};
  for (const [path, file] of Object.entries(files)) if (functionFileKey(path) === SOURCES_KEY) sources = (file as AnatomySourcesFile).sources ?? {};
  for (const [path, value] of Object.entries(files)) {
    const key = functionFileKey(path);
    if (!key || key === SOURCES_KEY) continue;
    const file = value as AnatomyFunctionFile;
    if (drafts || (key !== 'fixture' && file.status === 'approved' && approvedSystems.has(key))) out.set(key, withReferences(file, sources));
  }
  return out;
}

/** A loaded file's texts, each cite record given its page's APA 7 reference when the file carries one. */
export function functionsWithReferences(file: AnatomyFunctionFile): AnatomyFunctionMap {
  const references = file.references;
  if (!references) return file.functions;
  const out: AnatomyFunctionMap = {};
  for (const [id, entry] of Object.entries(file.functions)) {
    out[id] = entry.cite
      ? { ...entry, cite: entry.cite.map((cite) => (references[cite.url] ? { ...cite, apa7: references[cite.url] } : cite)) }
      : entry;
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
          .then((file) => (file ? functionsWithReferences(file) : {}))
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

/** What the card shows for a source page: its APA 7 reference and where on the page the fact is stated. */
export interface AnatomyCitation {
  apa7: string;
  where: string;
}

/**
 * The citation to show for `url`, one of the entry's sources: the first record for that page that a checker
 * confirmed and that has a reference. Null when there is none, or when the page was found not to state the fact.
 */
export function citationFor(entry: AnatomyFunction, url: string): AnatomyCitation | null {
  const cites = (entry.cite ?? []).filter((cite) => cite.url === url);
  if (cites.some((cite) => cite.verified === NOT_SUPPORTED)) return null;
  const cite = cites.find((candidate) => candidate.apa7?.trim() && candidate.where.trim());
  return cite?.apa7 ? { apa7: cite.apa7.trim(), where: cite.where.trim() } : null;
}

/**
 * The source page the card's icon links to: the first of the entry's sources with a checked citation to show, so the
 * reference in the tip and the link always belong to the same page; otherwise the entry's first source.
 */
export function shownSource(entry: AnatomyFunction): string | null {
  return entry.sources.find((url) => citationFor(entry, url)) ?? entry.sources[0] ?? null;
}

/** An APA 7 reference split into plain and italic runs: the titles APA sets in italics sit between asterisks. */
export function referenceRuns(apa7: string): { text: string; italic: boolean }[] {
  return apa7.split('*').map((text, index) => ({ text, italic: index % 2 === 1 })).filter((run) => run.text);
}
