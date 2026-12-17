# Anatomy lab search

One search box covers every body system the build shows. It matches the official BodyParts3D name first and then related names.

## How it works

- The index (`src/islands/anatomyallsearch.ts`) is built once, the first time the search opens, from the part lists the page already holds: names and related names only, never a 3D model.
- It is built only from the systems the build gate lets through (`labDataForBuild` and `publicAnatomySystems`), so a draft name is never searchable where drafts are hidden. The whole-body view is left out so nothing is listed twice.
- Case, accents, hyphens and word order are ignored. Ranking: exact name, name starts with the query, every word starts a name word, exact related name, related-name words, the query inside a name, inside a related name, a source id.
- Picking a result from another system opens that system with the lab's usual loading state, then selects the part. A part of the system on screen is chosen the way a list row is.
- The box is an ARIA combobox with a listbox: arrow keys, Enter, Escape, 44 px rows, and a spoken count of results.

## Related names: source and licence

Related names are never typed by hand. `scripts/build-anatomy-synonyms.mjs` reads Uberon's `uberon-basic.obo`, finds each term's FMA cross-reference (the FMA id BodyParts3D uses) and keeps its EXACT and RELATED synonyms. The output is `content/anatomy-synonyms/uberon-fma-synonyms.json`.

- Source: Uberon, https://github.com/obophenotype/uberon (release asset `uberon-basic.obo`; version recorded in the generated file).
- Licence: CC BY 3.0 (https://creativecommons.org/licenses/by/3.0/), stated in the ontology file's own header. Credit: Mungall CJ et al., "Uberon, an integrative multi-species anatomy ontology", Genome Biology 2012.
- Coverage is partial: only structures whose FMA id Uberon cross-references get names. Left and right parts, and many small branches, have none. To widen it, supply another openly licensed source (for example the FMA itself, CC BY 3.0, from the OBO Foundry or BioPortal) and extend the script; do not add names by hand.
- To regenerate: download `uberon-basic.obo` into its own empty folder, then `node scripts/build-anatomy-synonyms.mjs <path>`.

The generated file is read at build time only. Its names are attached to the structures of the systems the build shows, so they travel with the page props, not as a separate download.
