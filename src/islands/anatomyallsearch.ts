/**
 * One search across every body system the lab has (Christian, 2026-12-05). Pure logic, no DOM: unit tested in
 * tests/unit/anatomyallsearch.test.ts.
 *
 * The index is made from the part lists the page already holds (names and related names only, never a 3D model), built
 * once on first use. It is made from the systems the build gate let through, so a draft name is only ever in it where
 * the lab already shows drafts.
 *
 * Matching ignores case, accents, punctuation, hyphens and word order. Ranking, best first:
 *   1 the exact name        2 a name that starts with the query      3 every query word starts a name word
 *   4 an exact related name 5 every query word starts a related-name word
 *   6 the query inside a name (hyphens and spaces ignored: "precentral" finds "pre-central")    7 inside a related name
 *   8 the start of a source id ("fma 7204")
 * Within a rank shorter names come first, then left and right twins sit together (left before right), then the
 * student's current system, then the lab's own order.
 */
import { normalizeQuery, singular } from './anatomysearch';

export interface IndexSystem {
  key: string;
  title: string;
  structures: readonly { id: string; text: string; also?: readonly string[] }[];
}

interface Entry {
  id: string;
  name: string;
  systemKey: string;
  systemTitle: string;
  order: number;
  nameNorm: string;
  nameWords: string[];
  nameCondensed: string;
  alias: { text: string; norm: string; words: string[]; condensed: string }[];
  idNorm: string;
  base: string;
  side: number;
  /** Every system that lists this id (a structure can sit in more than one). */
  systems: { key: string; title: string }[];
}

export interface SearchIndex {
  entries: readonly Entry[];
}

export interface SearchHit {
  id: string;
  name: string;
  systemKey: string;
  systemTitle: string;
  /** The related name that matched, when the official name did not. */
  matchedAlias?: string;
  rank: number;
}

const SIDE_WORDS = new Set(['left', 'right']);

function split(value: string): string[] {
  const normalized = normalizeQuery(value);
  return normalized ? normalized.split(' ') : [];
}

/** "right femur" and "left femur" share a base; the side orders them: left, right, then neither. */
function baseAndSide(words: readonly string[]): { base: string; side: number } {
  const kept = words.filter((word) => !SIDE_WORDS.has(word));
  const side = words.includes('left') ? 0 : words.includes('right') ? 1 : 2;
  return { base: kept.join(' '), side };
}

export function buildSearchIndex(systems: readonly IndexSystem[]): SearchIndex {
  const entries: Entry[] = [];
  const byId = new Map<string, Entry>();
  let order = 0;
  for (const system of systems) {
    for (const structure of system.structures) {
      const seen = byId.get(structure.id);
      if (seen) {
        seen.systems.push({ key: system.key, title: system.title });
        continue;
      }
      const nameNorm = normalizeQuery(structure.text);
      const nameWords = nameNorm ? nameNorm.split(' ') : [];
      const { base, side } = baseAndSide(nameWords);
      const entry: Entry = {
        id: structure.id,
        name: structure.text,
        systemKey: system.key,
        systemTitle: system.title,
        order: order++,
        nameNorm,
        nameWords,
        nameCondensed: nameNorm.replaceAll(' ', ''),
        alias: (structure.also ?? []).map((alias) => {
          const norm = normalizeQuery(alias);
          return { text: alias, norm, words: norm ? norm.split(' ') : [], condensed: norm.replaceAll(' ', '') };
        }).filter((alias) => alias.norm !== ''),
        idNorm: structure.id.toLowerCase(),
        base,
        side,
        systems: [{ key: system.key, title: system.title }],
      };
      entries.push(entry);
      byId.set(structure.id, entry);
    }
  }
  return { entries };
}

/** True when the query word starts a name word, before or after plain plural stripping. */
function wordStarts(nameWord: string, queryWord: string): boolean {
  if (nameWord.startsWith(queryWord)) return true;
  const stem = singular(queryWord);
  return nameWord.startsWith(stem) || singular(nameWord).startsWith(stem);
}

/** Every query word starts its own, different, word of the name. */
function everyWordStarts(nameWords: readonly string[], queryWords: readonly string[]): boolean {
  const free = [...nameWords];
  for (const part of queryWords) {
    const at = free.findIndex((word) => wordStarts(word, part));
    if (at === -1) return false;
    free.splice(at, 1);
  }
  return true;
}

function sameWords(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return false;
  const left = [...a].map(singular).sort();
  const right = [...b].map(singular).sort();
  return left.every((word, i) => word === right[i]);
}

/** The rank of the best match of the query against the entry (1 best, 0 none), and the related name that earned it. */
function rankEntry(entry: Entry, queryWords: readonly string[], query: string, condensed: string): { rank: number; alias?: string } {
  if (sameWords(entry.nameWords, queryWords)) return { rank: 1 };
  if (entry.nameNorm.startsWith(query)) return { rank: 2 };
  if (everyWordStarts(entry.nameWords, queryWords)) return { rank: 3 };
  for (const alias of entry.alias) if (sameWords(alias.words, queryWords)) return { rank: 4, alias: alias.text };
  for (const alias of entry.alias) if (everyWordStarts(alias.words, queryWords)) return { rank: 5, alias: alias.text };
  if (condensed.length >= 3 && entry.nameCondensed.includes(condensed)) return { rank: 6 };
  if (condensed.length >= 3) {
    for (const alias of entry.alias) if (alias.condensed.includes(condensed)) return { rank: 7, alias: alias.text };
  }
  if (condensed.length >= 3 && entry.idNorm.startsWith(condensed)) return { rank: 8 };
  return { rank: 0 };
}

/**
 * The structures that match, best first, at most `limit`. `currentSystemKey` breaks ties toward the system on screen,
 * and a structure listed by several systems is returned once, under the current system when it is one of them.
 */
export function searchAllSystems(
  index: SearchIndex,
  query: string,
  options: { currentSystemKey?: string; limit?: number } = {},
): SearchHit[] {
  const queryWords = split(query);
  if (queryWords.length === 0) return [];
  const normalized = queryWords.join(' ');
  const condensed = normalized.replaceAll(' ', '');
  const current = options.currentSystemKey;
  const scored: { entry: Entry; rank: number; alias?: string }[] = [];
  for (const entry of index.entries) {
    const result = rankEntry(entry, queryWords, normalized, condensed);
    if (result.rank > 0) scored.push({ entry, ...result });
  }
  scored.sort((a, b) =>
    a.rank - b.rank
    || a.entry.nameNorm.length - b.entry.nameNorm.length
    || a.entry.base.localeCompare(b.entry.base, 'en')
    || a.entry.side - b.entry.side
    || Number(b.entry.systems.some((s) => s.key === current)) - Number(a.entry.systems.some((s) => s.key === current))
    || a.entry.order - b.entry.order);
  return scored.slice(0, options.limit ?? 40).map(({ entry, rank, alias }) => {
    const home = entry.systems.find((s) => s.key === current) ?? entry.systems[0]!;
    const hit: SearchHit = { id: entry.id, name: entry.name, systemKey: home.key, systemTitle: home.title, rank };
    if (alias) hit.matchedAlias = alias;
    return hit;
  });
}
