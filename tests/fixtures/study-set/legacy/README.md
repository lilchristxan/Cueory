# Old CSV files and the study sets they become

Each `.csv` or `.tsv` file here has a `.cueory.json` file with the same name: the study set the file must become.
`tests/unit/study-set-legacy-fixtures.test.ts` reads every table with `src/study-set/csv.ts` and compares the two exactly.

| Files | What they stand for |
| --- | --- |
| `flashcards.csv`, `quiz.csv`, `fill-in.csv` | The three older Cueory exports (section 1.4 of `docs/proposals/one-study-app.md`), as those tools write them |
| `flashcards-marked.csv` | The flashcards export of `src/study-set/csv.ts`, whose header says that an apostrophe before `=`, `+`, `-` or `@` is only a guard |
| `*-excel.csv` | Byte order mark, Windows line ends, empty columns at the end, blank rows made of commas |
| `*-excel-semicolon*.csv` | The same from a computer that separates cells with semicolons, so commas in the text have no quotes |
| `*-numbers.csv` | Every cell in quotes, no line break at the end |
| `fill-in-quoted-header*.csv` | A fill-in header in quotes, in a file separated with commas |
| `*-sheets.csv`, `*-sheets-tabs.tsv` | Plain line ends, tabs, extra named columns |
| `*-old-mac.csv` | Each line ends with a carriage return only |
| `fill-in-no-header.csv` | Lines with blanks and no header row |

The spreadsheet files were written by hand in the style of those apps. They were not saved by the apps themselves.

## Adding one

1. Add the table. Use everyday words only, never health facts, and nothing from a real student.
2. Write the `.cueory.json` file by hand, from what a person would expect. Do not copy what the reader returns, or the test
   proves nothing. The set's id is `set-` and the file's name, every time is `2026-12-24T00:00:00Z`, and an item without
   an id is named after its row (`row-2` is the first row under the header; blank rows count).
3. Run `npx vitest run tests/unit/study-set-legacy-fixtures.test.ts`. If the reader is wrong, fix the reader.

`.gitattributes` keeps git from changing the line ends.
