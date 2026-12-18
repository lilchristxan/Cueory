# Proposal: one study app (one question shell, one study-set format)

Status: proposal and inventory only. No product code changes in this pull request. Christian answered the six
decisions on 2026-12-18 (section 5); one question, the study-sets database table, is deliberately asked later. Written 2026-12-18 from `origin/staging` at `75b23ae86`.

## Summary for Christian (10 lines)

1. Today the same pieces (writing board, question card, choices, check and next, read aloud, flag, calculator, tachyyy, full screen) are built several separate times, so one change has to be made in many places.
2. Read aloud exists 3 times, cross-out 2 times, tachyyy 2 times, flag 2 times, and the answer-choice list at least 6 times.
3. Plan A: one "question shell" holds the board and the shared pieces. Each screen only says which pieces it wants (a short list), so a change is made once.
4. The shell comes in 2 layouts: full (math pages) and page (every other study screen). Every study screen gets the writing board, including flashcards, practice quiz, label it, organizer sort and the locked pre-test. The first step is the math flag: it becomes the same pop-up as everywhere else.
5. Plan A builds on the new drawing toolbar that another agent is finishing; it does not rebuild it.
6. Today every study tool saves in its own format, and moving between them loses things (titles, pictures, explanations, extra blanks) or breaks outright (a flashcards file opened as a quiz).
7. Plan B: one "Cueory study set" file (a JSON file, plus a spreadsheet CSV form) that every tool reads and writes. Exporting the JSON file and importing it again gives back exactly what you started with. The spreadsheet form is exact for cards, questions and fill-in; for anything else it tells you what it left out.
8. Moving a set between tools (cards to quiz, quiz to fill-in, math to questions, and so on) follows written rules. The screen always says what carried over, what we filled in for you, what was too long or could not move. Nothing is cut short or dropped silently.
9. Real questions and answer keys stay in the private question store. A study-set file never contains them; the mapping is described here, in words only.
10. You decided all six questions. The study-sets database table is asked once the format settles. Question bookmarks and folders are account-only and ship as a follow-up to the notebook database. Math practice and case studies are in version 1; the games stay out.

Technical sections follow.

---

## 1. Inventory

### 1.1 Question surfaces

"Own" means the surface re-implements the piece itself; "shared" means it imports the one copy. File paths are under `src/`.

| Surface | Files | Where it is mounted | Frame | Pieces it re-implements or does without |
| --- | --- | --- | --- | --- |
| Math practice (step builder, measure it, pump, is this safe, quiz) | `islands/ScratchBoard.tsx`, `ScratchBoard{Step,Syringe,Pump,Safe,Quiz,Practice}.tsx`, `ScratchBoardParts/Panels/Choices.tsx`, `BoardShell.tsx` | `pages/learn/math/[module]/practice/[activity].astro` | Full board (`BoardShell` then `BoardLayers`, layout `math`), own top bar (back, crumbs, logo) | Own: action row (`mb-actions`), read aloud (`lib/math-board/speech.ts`), flag (an email link `flagHref`, not the flag form), cross-out (`lib/math-board/choices.ts`), choice keys (`useChoiceKeys` in `ScratchBoardQuiz.tsx`), full screen (own `FullscreenButton` plus `PracticeMoreMenu`). Calculator and the tachyyy stopwatch live only here and in `QuestionBoardLayers`. |
| Math pre-test | `islands/MathPretest.tsx`, `MathPretestCard/Results.tsx` | `pages/learn/math/pretest.astro` | Same math board | Reuses the four `ScratchBoard*` activities; adds the question count line and a skip button through `ScratchBoard`'s `pretest` prop. |
| Math case study | `islands/medkit/CaseStudy.tsx`, `CaseSteps.tsx`, `OrderSheet.tsx`, `lib/medkit/*` | `pages/learn/math/[module]/case/[case].astro` | Same math board | Own Back/Check/Next row, own step checker (`lib/medkit/casestudy.ts`), own choice grid (`medkit/ChoiceGrid.tsx`). |
| Math worksheet | `islands/WorksheetChecks.tsx` | `pages/learn/math/worksheet.astro` | None | Own check UI. Printed sheet, no board. |
| Real questions (published) | `islands/PublishedQuestions.tsx` then `QuestionsPlayer.tsx`, `questionsremote.ts`, `studyrecorder.ts` | `pages/learn/questions.astro` | Study-page board (`QuestionBoard.tsx` then `QuestionBoardLayers.tsx`, layout `page`) | Own: radio/checkbox choice list, rationale display, keyboard 1 to 9 (shared `useChoiceShortcuts`). Sets `BoxFlagContext=false` because the page has its own flag. |
| Sample questions | `islands/QuestionsSample.tsx` then `QuestionsPlayer.tsx` | `pages/learn/study-skills/questions.astro` | Study-page board | Same player as above. |
| Unit pre-test (real) | `islands/UnitPretest.tsx`, `PretestPlayer.tsx` then `QuestionsPlayer.tsx` | `pages/learn/pretest/[unit].astro` | Study-page board | Same player (`hideRetry`, `onFinish`). |
| Pre-test preview (lockdown) | `islands/PretestSession.tsx`, `Lockdown.tsx` | `pages/preview/pre-test.astro` | None | Own radio list, own progress, no read aloud, no flag, no cross-out, no board. |
| Learn mode | `islands/LearnSession.tsx`, `learn.ts` | `pages/learn/[lesson]/learn-mode.astro` | Study-page board | Own choice buttons and typed-answer step; `SpeakButton` (`speech.ts`) for read aloud; `TachyyyMode` (countdown) for tachyyy; no flag, no cross-out. |
| Adaptive study / Review | `islands/AdaptiveStudySession.tsx`, `ReviewSession.tsx` | `learn-mode.astro`, `pages/preview/adaptive-learning.astro` | Study-page board | Use `QuestionActions` (shared). Cards only (reveal then rate). |
| Fill-in (lesson) | `islands/FillInBoard.tsx`, `fillin.ts` | `pages/learn/[lesson]/fill-in.astro` | Study-page board | Shared `QuestionActions`, `CrossOutButton`, `useChoiceShortcuts`. Own typed/dropdown answer, own resume snapshot. |
| Flashcards (lesson) | `islands/CardDeck.tsx`, `cards.ts`, `cardkeys.ts` | `pages/learn/[lesson]/cards.astro` | None | `SpeakButton`; own stars, progress and resume. |
| Matching (scrapped for now) | `islands/MatchingBoard.tsx`, `matching.ts` | `pages/learn/[lesson]/matching.astro`, hidden in `config/modes.ts` | None | No own format: it is a view of card pairs. |
| Organizer sort (lesson) | `islands/OrganizerBoard.tsx`, `organizer.ts` | `pages/learn/[lesson]/organizer.astro` | None | `ReadAloudButton` (shared), `TachyyyMode` countdown, own resume. |
| Flashcards builder | `islands/flashcards/*` | `pages/cards.astro` | None | Own study screen (`flashcards/Study.tsx`) with `SpeakButton`; own print. |
| Practice quiz builder and taker | `islands/practicequiz/*` | `pages/practice-quiz.astro` | None | Own choice list in `Taker.tsx`, own scoring (`quiz.ts`), own print. No read aloud, flag, cross-out or board. |
| Fill-in builder | `islands/fillin/*` | `pages/fill-in.astro` | None | Own practice screen (`fillin/Practice.tsx`), own print. |
| Label it | `islands/labelit/*`, `labelit.ts` | `pages/learn/study-skills/label-it.astro` | None | Own editor, own review session with Again/Hard/Good/Easy rating (`labelit/Review.tsx`), own zoom. |
| Diagram editor ("organizer") | `islands/DiagramEditor.tsx`, `diagram*.ts` | `pages/organizer.astro` | None | Own canvas; not a question surface. |
| Notebook | `islands/notebook/*`, `NotesPanel.tsx`, `scripts/notesdock.ts` | `pages/notebook.astro`; the notes dock on study pages | None | Notes dock is page-level; question players only set `data-note-busy`. |
| Tachyyy game and Stat game | `islands/StatGame.tsx`, `pages/play/{tachyyy,stat}.astro` | `/play/...` | None | Own question loop and timer. Games, not study surfaces; listed for completeness. |

### 1.2 Shared pieces and how many copies exist

| Piece | Copies today | Where |
| --- | --- | --- |
| Scratch board layers (paper, ink, zoom, eye, stopwatch) | 1 (two frames: `BoardShell` full, `QuestionBoard` page) | `BoardLayers.tsx`, `QuestionBoardLayers.tsx`. The drawing toolbar is being replaced by one shared component in `task-board-toolbar-v2` (`BoardToolbar.tsx`, in progress in worktree `toolbar2`). Section 2 builds on it. |
| Read aloud | 3 | `SpeakButton.tsx` + `islands/speech.ts`; `QuestionParts.tsx` `ReadAloudButton` + `readaloud.ts`; `lib/math-board/speech.ts` `browserReadAloud` (used by `ScratchBoard.tsx`). All sit on `anatomyspeech.ts` or `speechSynthesis`, with different voice choice and "no voice" behavior. |
| Cross-out | 2 | `islands/crossout.ts` (set of option ids) and `lib/math-board/choices.ts` (`struck` indexes). |
| Choice keys (1 to 9, Shift cross out, Enter) | 2 | `useChoiceShortcuts` in `QuestionParts.tsx`; `useChoiceKeys` in `ScratchBoardQuiz.tsx` (wraps the first and adds Enter). |
| Answer-choice list | 6+ | `QuestionsPlayer.tsx`, `ScratchBoardChoices.tsx`, `PretestSession.tsx`, `LearnSession.tsx`, `practicequiz/Taker.tsx`, `FillInBoard.tsx` dropdown, `medkit/ChoiceGrid.tsx`. |
| Check / next / primary action row | 3 | `QuestionActions` (page layout), `mb-actions` in `ScratchBoard.tsx` (math layout), `CaseStudy.tsx` own row; `Taker.tsx` own buttons. |
| Flag | 2 | Inline form `FlagMount.tsx` through `QuestionActions`; an email link (`flagHref`) on the math pages. |
| Tachyyy | 2 | Stopwatch inside `BoardLayers.tsx` (`race`); countdown `TachyyyMode.tsx` (`tachyyymode.ts`, own storage key). |
| Calculator | 1 (two mounts) | `ScratchBoardPanels.tsx` `CalculatorPanel`, mounted by `ScratchBoard.tsx` and by `QuestionBoardLayers.tsx` only when `calculator` is set; nothing on study pages sets it today. |
| Full screen | 3 mounts | `FullscreenButton.tsx` (`ScratchBoard`, `NotebookApp`), `PracticeMoreMenu.tsx`, `components/StudyBar.astro` on lesson pages. One underlying script (`scripts/fullscreen.ts`). |
| Notes panel | 1 | `NotesPanel.tsx` through `notesdock.ts`; not part of any question component. |
| Bookmark | 0 for questions | Only anatomy has bookmarks (`anatomybookmarks.ts`, `AnatomyLab.tsx`). A question bookmark is new. |
| Resume snapshot | 1 helper, 4 users | `scripts/resume.ts` used by `CardDeck`, `MatchingBoard`, `OrganizerBoard`, `FillInBoard`, `UnitPretest`. |
| CSV reader/writer | 3 | `flashcards/csv.ts` (`parseCsv`), `fillin/csv.ts` (`readCsv`), `practicequiz/csv.ts` (`parseDelimited`). |

### 1.3 Every import and export format today

| Mode | Reads | Writes | Fields carried | Limits |
| --- | --- | --- | --- | --- |
| Flashcards builder (`flashcards/csv.ts`, `deck.ts`, `Dialogs.tsx`) | CSV with header `front,back` (comma or tab), pasted or file | CSV `front,back` (CRLF); print sheets | `front`, `back`. Line breaks inside a cell are collapsed to one space on import. | file 2,000,000 bytes (`Dialogs.tsx`); title 120 chars |
| Practice quiz (`practicequiz/csv.ts`, `quiz.ts`, `ImportDialog.tsx`) | CSV, TSV or semicolon file with header (`question`, `option 1..n` or `choice n`, `correct`, `explanation`); pasted blocks (question line, one choice per line, `*` marks correct) | CSV (same columns, blank choices dropped); print sheet | `question`, up to 8 options, `correct` as numbers (`1;3`; letters also read), `explanation`. Type is inferred (2 or more correct = select all). Formula-safe cells (leading `'`). | file 1,000,000 chars; 100 questions; 8 choices (min 2); title 100; question 500; choice 200; explanation 1000 |
| Fill-in builder (`fillin/csv.ts`, `model.ts`, `FillInApp.tsx`) | CSV, first cell of each row is a line; header row skipped when it equals the long header text | CSV with that header, one line per row, CRLF; print | One line of text with blanks as `[[word]]`; extra accepted answers as `[[word\|other]]`; many blanks per line | file 524,288 bytes; 300 lines; 500 chars per line |
| Fill-in (lesson) (`fillin.ts`, `content/fill-in/*.json`) | JSON `{id, lesson, status, items:[{id, sentence, distractors?}]}` | none | `sentence` with exactly one `[[answer]]`; optional `distractors` | collection schema: sentence 400, distractor 200 |
| Label it (`labelit/*`, `content/label-it/*.json`) | Built-in JSON by site path only (`isOwnPath`); the editor's own picture upload | none: no export, no import, no save | Content JSON: `image{src,alt,width,height,credit}` and `labels[{id,text,x,y,w,h}]` in percent (0 to 100). Editor model: shapes `rect/ellipse/polygon/text` in 0 to 1, optional `group`. | picture file 10 MB, then scaled to 1280 px and capped at 2,000,000 characters as a data address |
| Organizer sort (lesson) (`organizer.ts`, `content/organizer/*.json`) | JSON `{id, lesson, status, title, groups[{id,name}], items[{id,text,group}]}` | none | groups and items | 2 to 4 groups; 4 to 12 items; text 1000; ids lowercase-dash |
| Diagram editor (`diagramdrawio.ts`, `diagramexport.ts`) | `.drawio` / `.xml` (`parseDrawioXml`) | `.drawio`; PNG (`downloadPng`) | `shapes[{id,kind,x,y,w,h,text,swatch,dashed,size,bold,soft,align,cols,rows,cells}]`, `links[{id,from,to,dashed,head,swatch,route}]` | 200 shapes, 400 links, 200 chars of text |
| Matching (`matching.ts`) | none | none | Derived from card `{front, back}` pairs | 6 pairs per round |
| Notebook (`notebook/io.ts`) | Markdown page; JSON backup `{version:1, exportedAt, pages[{title, courseId, doc}]}` | Markdown per page; the JSON backup | page title, course id, editor document | clip text 5,000 chars (`clips.ts`); `notebookstore.ts` does not persist (`persists:false`) |
| Lesson content (`content/cards`, `questions`, `fill-in`, `label-it`, `organizer`, `lessons`) | Astro collections checked in `content.config.ts` | none | Cards `{id,front,back,blank?}`; questions `{id,status,type single\|sata,stem,choices[{id a-e,text}],key[],rationales{id:text}}` | cards front 300, back 600; question stem 400, choice 300, rationale 400; 2 to 5 choices; 30 questions per file |
| Templates (`content/samples/templates`) | `practice-quiz.csv` (the quiz importer's template, read by `csvTemplate()`), `lesson-board.json` (label-it set with `lo/bloom/level/anchor`), `crossword.csv`, `pillo.csv`, `word-path.csv` (games) | | | |
| Private question bank (`docs/BATCHES.md`, schema `supabase/migrations/...items_and_versions.sql`) | Review batch CSVs: `items.csv`, `key.csv`, `facts.csv`, `sources.csv`, `concepts.csv`, `reviewers/*.csv` | `passed/failed/pending.csv`, `report.md` | stem, `choice_a..e`, `type`, `rationale`, `rationale_a..e`, tags (`concept`, `thinking_level`, `technique`), `fact_ids`, `source_ids` | DB: stem 1000, choice 300, rationale 600, ids `a` to `e` |

Nothing a student builds is kept: `fillInStore`, `quizStore` and `notebookStore` are all `persists:false`, flashcards decks and Label it pictures live in the open tab, and the only local saves are the resume snapshots (`scripts/resume.ts`) and the adaptive record.

### 1.4 What breaks or is lost today when data moves between modes

Verified by reading the parsers. "Result" is what a student sees.

| Move | Result |
| --- | --- |
| Quiz CSV into flashcards | Header is not exactly `front,back` (the check needs two columns), so the header row becomes a card and only the question and option 1 survive; options 2 to n, `correct` and `explanation` are dropped with no warning. |
| Flashcards CSV into quiz | Error: the first row needs a `question` column. |
| Flashcards CSV into fill-in | Each card's `front` becomes a line (the header word `front` becomes a line too); every `back` is dropped; the lines have no blanks. |
| Fill-in CSV into flashcards | The long header row becomes a card; each line becomes a `front` with the literal `[[ ]]` text and an empty `back`. |
| Quiz CSV into fill-in | Only the question text of each row survives, with no blanks. |
| Any export into any other | Titles are never written (flashcards, quiz and fill-in files have no title), so a set always comes back as "New set". |
| Quiz to file and back | Pictures never leave the page (by design in `quiz.ts`); ids are regenerated; the explanation is one text per question. |
| Sample question (per-choice rationales) to quiz CSV | The rationale of each choice has no column; at most one `explanation` fits. |
| Quiz question to the question bank or content | A quiz question with 6 to 8 choices cannot be a bank item (ids `a` to `e`, at most 5); quiz `multiple` is called `sata` in content and the bank; a single explanation cannot satisfy "a rationale for every choice". |
| Fill-in builder line to the lesson fill-in player | The player needs exactly one blank (`sentenceParts` throws otherwise); the builder allows many; the builder's accepted alternatives (`[[a\|b]]`) and the lesson's `distractors` have no place in each other's shape. |
| Card with `blank` (content) to the flashcards builder | `blank` (the word the learn mode blanks out) has no column and is lost. |
| Label it content labels to the Label it editor | One way only, percent to fraction, in `LabelItApp.tsx`; the editor cannot save anything. A mask carries no answer text, so a mask cannot become a card with a written answer. |
| Notebook JSON backup, round trip | Page ids, `parentId` (child pages flatten), the trash flag and clip provenance are not in the file. |
| Notes to cards, cards to notes, organizer sort to diagram, diagram to anything | No path exists. |
| Flashcards CSV and fill-in CSV | Cells starting `=`, `+`, `-`, `@` are written as they are, so a spreadsheet can run them as formulas. Only the quiz CSV guards this (`safeCell`). |
| Delimiters | Flashcards: comma or tab. Quiz: comma, tab or semicolon. Fill-in: comma only. |

---

## 2. Part A: one question shell

### 2.1 Target

One component, `QuestionShell`, owns everything around a question. A surface supplies only its question content and a short list of options. Folder: `src/islands/question-shell/` (new). The drawing toolbar stays where it is (`BoardLayers` and the new `BoardToolbar` from `task-board-toolbar-v2`); the shell wraps `BoardLayers`, it does not touch the toolbar.

Two layouts, rendered by the same code, and the board on every study screen (decision D-215):

| Layout | Replaces | Used by |
| --- | --- | --- |
| `full` | `BoardShell` + the frame and top bar inside `ScratchBoard.tsx` | math practice, math pre-test, math case study |
| `page` | `QuestionBoard.tsx` + `QuestionBoardLayers.tsx` | questions, unit pre-test, learn, review, adaptive, fill-in, and now also flashcards (lesson deck and builder study screen), organizer sort, practice quiz taker, fill-in practice, label it review, and the lockdown pre-test |

"Study screen" means a screen where a student answers or reviews. Builders and editors (the flashcards editor, quiz builder, label it editor, diagram editor, notebook) are authoring screens and are not given the board. There is no `plain` layout any more. Two things need a real test, not an assumption: the board's pointer layer must not steal input from label it's own canvas (marks only on the board outside the picture box), and the lockdown pre-test must keep its exits (`Lockdown.tsx`) working with the board's full-screen and eye buttons.

### 2.2 Component tree

```
QuestionShell                      props below; owns questionKey, focus (eye) state, race state
├─ ShellFrame (layout)             full: mb-root + corner caps; page: edge-to-edge fit
│  ├─ BoardLayers (lazy)           existing; features.board only; includes BoardToolbar when it lands
│  │   └─ top slot: ShellTools     eye, calculator, tachyyy, fullscreen, more menu (one list, filtered by features)
│  └─ QuestionBox (mb-box / card)
│      ├─ ShellHeader              kicker, progress, pretest count, "sample" label
│      ├─ {children}               the surface's question content (data-question-scope)
│      └─ ShellActions             the one bottom row: surface actions, read aloud, bookmark, flag
└─ ShellPanels                     calculator panel; notes stays the page-level dock
```

Shared building blocks the surfaces also import directly (so the six choice lists become one):

- `QuestionChoices` (single, multiple, cross-out, marks with words and symbols, rationale line, keys 1 to 9 / Shift / Enter).
- `useReadAloud(text)` and one `ReadAloudButton` (merges the three copies; keeps today's rule: on-device voice only, hidden or a plain "needs a voice" note).
- `useCrossOuts(optionIds)` (merges `crossout.ts` and `math-board/choices.ts` strike logic).
- `TachyyyControl` with `mode: 'stopwatch' | 'countdown'` (merges the board's stopwatch and `TachyyyMode`; one settings storage key).
- `FlagControl` (the inline form, `FlagMount`; the email link goes away in the last migration step).

### 2.3 Props

```ts
type SurfaceId =
  | 'math-practice' | 'math-pretest' | 'math-case' | 'questions' | 'unit-pretest' | 'learn'
  | 'review' | 'fill-in' | 'cards' | 'organizer-sort' | 'quiz-taker' | 'fill-in-practice'
  | 'label-it' | 'pretest-lockdown';

interface ShellFeatures {                 // every key optional; defaults come from the preset
  board: boolean;                         // writing board and its tools
  hideTools: boolean;                     // the eye
  calculator: false | { start?: CalcState };
  tachyyy: false | 'stopwatch' | { countdown: { guessing: boolean; onTimeUp(): void } };
  readAloud: boolean;                     // button shown only if `speech` is given and a voice exists
  bookmark: boolean;                      // shown only to a signed-in student (D-217)
  flag: 'form' | false;                   // the email link is removed in step S0
  fullscreen: boolean;
  crossOut: boolean;                      // provided to QuestionChoices through context
}

interface QuestionShellProps {
  layout: 'full' | 'page';
  surface: SurfaceId;                     // picks the preset; becomes data-surface for tests
  questionKey: string | number;           // new question: clears ink, cross-outs, timers
  item?: { setId?: string; itemId: string };   // what flag and bookmark refer to
  features?: Partial<ShellFeatures>;      // overrides on top of the preset (rare)
  header?: { kicker?: string; progress?: Progress; count?: string; sample?: boolean };
  speech?: string;                        // text for read aloud
  actions: { primary?: ShellAction; secondary?: ShellAction[]; extra?: ReactNode };
  chrome?: { backHref: string; crumbs: string[]; closeHref: string; homeHref: string }; // layout 'full' only
  children: ReactNode;
}
```

### 2.4 How a surface opts in

All defaults live in one file, `question-shell/presets.ts`:

```ts
export const PRESETS: Record<SurfaceId, { layout: Layout; features: ShellFeatures }> = {
  'math-practice': { layout: 'full', features: { board: true, hideTools: true, calculator: {}, tachyyy: 'stopwatch',
                     readAloud: true, bookmark: true, flag: 'form', fullscreen: true, crossOut: true } },
  'questions':     { layout: 'page', features: { board: true, hideTools: true, calculator: false, tachyyy: 'stopwatch',
                     readAloud: true, bookmark: true, flag: 'form', fullscreen: false, crossOut: true } },
  'cards':         { layout: 'page', features: { board: true, hideTools: true, calculator: false, tachyyy: false,
                     readAloud: true, bookmark: true, flag: 'form', fullscreen: false, crossOut: false } },
  // ...one line per surface
};
```

Turning calculator, tachyyy or bookmark on for a surface is a one-line change here, and a unit test (`presets.test.ts`) fails if a surface has no preset, uses a feature its layout cannot draw, or sets `calculator` outside the math surfaces without a listed reason. Changing a piece (say, the read-aloud icon) is one edit in its building block and reaches every surface at once.

A surface becomes thin. Example, `QuestionsPlayer` today renders `QuestionBoard`, a card, `QuestionActions`; it becomes:

```tsx
<QuestionShell layout="page" surface="questions" questionKey={q.id} item={{ itemId: q.id }}
  speech={questionSpeech(q.stem, q.choices.map(c => c.text))}
  actions={{ primary: answer ? next : check }}>
  <QuestionChoices type={q.type} choices={q.choices} marks={marks} rationales={answer?.rationales} ... />
</QuestionShell>
```

The remote-checking logic (`questionsremote.ts`, `check_answer` RPC) is untouched: the shell has no knowledge of answers.

### 2.5 Migration order (one small pull request each, no visual change except where an approved render says so)

Each step keeps the old component as a thin re-export until its last user has moved, so every pull request is small and revertible. Each adds or updates a Playwright screenshot comparison for the surfaces it touches, so "no visual change" is checked, not assumed.

| Step | Pull request | Visual change |
| --- | --- | --- |
| S0 | **Flag first.** One `FlagControl` (the existing `FlagMount` panel). The math pages (`ScratchBoard.tsx`, `CaseStudy.tsx`, pre-test) drop the email link (`flagHref`) and open the same pop-up, registering the current item for the flag as the questions pages do. `mailto` is removed from the code. | Visible: the flag opens a pop-up instead of an email (decision D-216) |
| S1 | `question-shell/` types, `SurfaceId`, `presets.ts`, `presets.test.ts`. No component uses it yet. | none |
| S2 | One read-aloud: `useReadAloud` + `ReadAloudButton`; `SpeakButton`, `ReadAloudButton` in `QuestionParts` and the math `IconButton` speaker call it. Each keeps its current skin through a `variant` prop. | none |
| S3 | One cross-out + one `QuestionChoices` key handler (merge `crossout.ts` and `math-board/choices.ts` strike; `useChoiceKeys` and `useChoiceShortcuts` become one hook). | none |
| S4 | `ShellActions` replaces `QuestionActions` (page) first; `mb-actions` (full) next as a second PR; same markup and test ids. | none |
| S5 | `QuestionShell` layout `page`: `QuestionBoard` + `QuestionBoardLayers` become a re-export. The users switch one per PR: `QuestionsPlayer`, `FillInBoard`, `LearnSession`, `ReviewSession`, `AdaptiveStudySession` (and the two thin wrappers). | none |
| S6 | `TachyyyControl`: one component, two modes, one settings key. Both existing behaviors kept exactly. | none |
| S7 | Land after `task-board-toolbar-v2` is merged: `QuestionShell` layout `full`; `BoardShell` and the frame in `ScratchBoard.tsx` become thin; the four activities, math pre-test and case study opt in. | none (its own render change ships first, separately) |
| S8 | **The board on every study screen**, one surface per pull request, each in the `page` layout with its preset: `CardDeck`, `flashcards/Study`, `OrganizerBoard`, `practicequiz/Taker`, `fillin/Practice`, `labelit/Review`, `PretestSession` (lockdown). Adds the board, eye, read aloud and flag to surfaces that had none. | Visible: the board appears behind each of these screens (decision D-215). Each pull request ships its own screenshots for Christian |
| S9 | Bookmark control, account only: the button is shown to signed-in students, saves to the database (saved-question bookmarks and folders, section 3.9), and does not exist for signed-out students. Starts only after the notebook database pull request has merged and its bookmarks follow-up exists. | New button (decision D-217) |
| S10 | Delete the old wrappers and dead CSS (`mb-actions`, duplicate choice styles). | none |

A rule for every step: the shell is allowed to call `BoardLayers` and lazy-load it; it must never put answer data into the page (rule 1 of `CLAUDE.md`).

---

## 3. Part B: one study-set format

### 3.1 Principle

A set is the one thing a student owns. Every mode is a view of a set: it reads the items it understands, ignores the rest without deleting them, and writes back into the same set. "Moving a set to another mode" is opening the same file in a different view; converting items (card to question, and so on) is a separate, explicit action that creates new items and keeps the originals.

### 3.2 The file: Cueory study set, version 1

JSON, UTF-8, extension `.cueory.json`. Plain text only: no HTML, no scripts, no remote addresses other than same-site paths.

```jsonc
{
  "format": "cueory-study-set",
  "version": 1,
  "id": "set-2c1f...",                 // 8 to 64 chars, [a-z0-9-]; kept forever
  "title": "Cardiac meds",             // 1 to 120
  "description": "",                   // 0 to 500
  "language": "en",
  "created": "2026-12-18T17:00:00Z", "updated": "2026-12-18T17:10:00Z",
  "author": { "name": "", "origin": "user" },   // origin: user | cueory-sample; never "bank" in a file
  "sample": false,                     // true only for labeled public samples
  "scope": { "course": "med-surg-1", "module": "", "objectives": [] },
  "tags": [],
  "sources": [ { "id": "s1", "title": "", "url": "https://...", "license": "" } ],
  "assets": [ { "id": "img1", "kind": "image", "path": "/learn/.../house.svg", "alt": "", "width": 800, "height": 600, "credit": "" } ],
  "items": [ /* section 3.3 */ ],
  "ext": {}                            // unknown fields are kept here, never dropped
}
```

Common fields on every item: `id` (1 to 64 chars, `[A-Za-z0-9._-]`, unique in the set, never reused), `kind`, `status` (`draft | sample | published`), `tags[]`, `scope` (optional module/objective override), `sourceIds[]`, `hint` (optional, 300), `created`, `updated`, `derivedFrom` (an item id, set only by the conversion action), and `ext{}`.

### 3.3 Item kinds

| Kind | Fields (beyond the common ones) | Today's mode(s) |
| --- | --- | --- |
| `term` | `front` (1 to 600), `back` (1 to 1200), `blank` (optional: the word in `back` the learn mode blanks), `image` (optional asset id) | flashcards, learn, matching, adaptive/review, content cards |
| `mcq` | `stem` (1 to 1000), `answerType` `single \| multiple`, `choices[{id, text (1 to 300)}]` (2 to 8; ids `a` to `h`), `answer[]` (choice ids), `rationale` (overall, 0 to 1000), `choiceRationales{id: text (0 to 600)}`, `image` (optional) | practice quiz, questions players, content questions, pre-tests |
| `cloze` | `text` with one or more `[[word\|alt\|alt]]` blanks (1 to 500), `distractors[]` (0 to 8, each 200) | fill-in builder, lesson fill-in |
| `occlusion` | `asset` (asset id), `masks[{id, shape rect\|ellipse\|polygon, x, y, w, h, points?, group?, answer?}]` in 0 to 1, `texts[{id, x, y, w, h, text}]`, `mode` `all \| one` | Label it |
| `sort` | `groups[{id, name}]` (2 to 4), `entries[{id, text, group}]` (4 to 12) | organizer sort lesson |
| `diagram` | `shapes[]` and `links[]` exactly as `Diagram` in `islands/diagram.ts` (versioned inside `ext.diagramVersion`) | diagram editor |
| `math` | `activity` (`step-builder`, `measure-it`, `pump`, `is-this-safe`, `quiz`), and the activity's own fields as in `lib/math-board/problems.ts`: for example `given`, `tray[{id, factor}]`, `unit`, `roundUnit` (step builder); `volume`, `hours`, `dropFactor` (pump); `choices[]` (quiz); `options[]` and the order rows (is this safe). Common to all: `order[{k, v, bold?}]`, `kicker`, `progress?`. Answer fields (`rightFactor`, `result`, `target`, `rightIndex`, `feedRight`, `feedWrong`, `why`) live in `solution{}` and are present only when `sample` is true (see 3.8). | math practice, math pre-test |
| `case` | Self-contained: `title`, `caseKind` (`injection`, `oral`, `three-checks`), `now` (24-hour time as the case opens), `patient` (an id in this item's `patients`), `order` (the `CaseOrder` of `lib/medkit/types.ts`), `patients[]` (every patient the steps can show, including the distractor patients of `pick-patient`: `PatientBand` fields `id`, `name`, `dob`, `mrn`, `allergies[]`, `room?`), `labels[]` (the `DrugLabelData` of every drug label the steps use: `pick-supply` options and the `check-label` label), `rights[]` (`{id, name}` in the order the tracker shows them), `steps[]` where each step has `kind` (`pick-supply`, `pick-syringe`, `draw-dose`, `count-tablets`, `pick-patient`, `pick-time`, `pick-site`, `pick-choice`, `check-label`), `prompt` and the kind's options (clocks and pills are written inside their steps); the module comes from `scope.module`. Step answers live in `solution{}` under the same rule as `math`. Patient, label and right records are public samples only, in the existing sample shape (made-up names and numbers, `sample: true`); nothing patient-like beyond that shape is allowed, and a real (non-sample) case is never written to a file (3.8). | math case studies |
| `note` | `title` (1 to 200), `doc` (the editor's JSON or null, validated against the notebook's node list), `courseId` (one of the notebook's course ids, including `anatomy-lab`; required), `parentId?` (another `note` id in the set; top-level notes only, so one level; a child's `courseId` must equal its parent's), `trashed` (boolean, default false), `trashedAt?` (ISO time; present only when `trashed`), `provenance?{path, title}` | notebook pages and clips |

Rules: `answer` ids must exist in `choices`. `single` has exactly one answer. `multiple` (select all that apply) has **one or more** answers: a question with `type: sata` and a single correct choice is valid today (`questions.ts` accepts it, and the publish guard only rejects fewer than one correct), so it stays `multiple` and keeps checkboxes in every view. The quiz builder's inference ("two or more ticked = select all") stays local to the quiz builder, which writes the inferred type when it authors a question; when the quiz view opens an imported item it uses the item's declared `answerType`, not the inference (P4b adds an optional `answerType` to the quiz's `Question`, with a test that a one-answer `multiple` still draws checkboxes and scores as select-all). Content and bank `sata` map to `multiple` and back with nothing else changed. Every id is unique inside its list. Masks keep an optional `answer` string (new): today's editor has no answer text on a mask, so on convert it is filled from a text shape the mask covers, if any.

**Every reference resolves inside the file.** A study set is self-contained: nothing an item points to lives in the code, in sample data or in another file. The validator checks each reference and reports the path of any that does not resolve:

| Reference | Must exist in |
| --- | --- |
| item `sourceIds[]` | the set's `sources[]` |
| `image` (on `term`, `mcq`), `occlusion.asset` | the set's `assets[]` |
| `note.parentId` | another `note` in the set (top level only) |
| `case.patient`, each `pick-patient` option, `pick-supply` options and answer, the `check-label` label, each step's `right` | that `case` item's own `patients[]`, `labels[]`, `rights[]` |
| `answer` ids, `choiceRationales` keys | the item's `choices` |
| `sort` entry `group`; diagram link `from` and `to` | the same item's groups or shapes |
| `mask.group` | nothing: it is a shared grouping key (masks with the same value form one card, as `groupShapes`/`cardsOf` in `src/islands/labelit/model.ts` do), not a reference, so it is never validated against mask ids |
| `derivedFrom` | a warning, not an error, when the original has since been deleted (the converted item stays valid) |

Two kinds of reference are deliberately **not** carried in the file because they are fixed vocabularies in the code: `pick-syringe` ids (`SyringeId`, the syringe specs in `lib/medkit/syringes.ts`) and body-site ids (`SiteId`). They are listed in the format's version-1 spec, an unknown id makes the item "unsupported here" and is kept verbatim, never dropped, and a new syringe or site is added with a format minor version. The math activities keep their data (label card, factors, units, progress) inside the item. Note documents keep any picture as a same-site path, as clips already do.

Unknown `kind`s (anything added later) are kept verbatim and shown in every mode as "N items this mode cannot use". They are never deleted by a save. Math practice and case studies are in version 1 (decision D-219): the engines (`ScratchBoard*`, `medkit/*`) remain what plays them, but a `math` or `case` item can now be exported, imported and converted into the other tools (3.5). The games (`play/*`, tachyyy, stat) stay out, and matching stays hidden and works from cards.

### 3.4 CSV form (for spreadsheet users)

One CSV, header required, UTF-8, comma (tab and semicolon read, comma written), RFC 4180 quoting, CRLF, and the formula guard of the quiz CSV on every cell. Lists use `;` (as `docs/BATCHES.md` does).

Columns (all optional except `kind`; unknown columns are kept and written back):

`kind, id, front, back, blank, stem, answer_type, choice_1 ... choice_8, answer, rationale, rationale_1 ... rationale_8, text, distractors, group, tags, module, objective, sources, status`

- `kind` is `term | mcq | cloze` (one row per item). A `sort` set is not written to CSV; `group` stays as a read-only column so a spreadsheet of `text, group` pairs can still be imported as new `sort` or `term` items (a one-way import, never an export).
- `answer` is choice numbers (`1;3`); letters are read too.
- Set-level fields travel in the first rows as `kind=set` with `key,value` in `front,back`: `title`, `description`, `language`, `id`.
- **The CSV is lossless only for plain `term`, `mcq` and `cloze` items** (cards, questions and fill-in). The JSON file is the only lossless format for everything else. This is the decision: there is no reversible encoding of nested parts (sort groups and entries, masks, diagram shapes, notes) in a spreadsheet, because it would be unreadable to the people the CSV is for.
- What the CSV does not carry, for any item: `ext`, `derivedFrom`, `created`, `updated` (set-level time stamps travel in the `kind=set` rows), `image` and the set's `assets` and `sources[]` details (a `sources` cell holds source ids only). Whole items of kind `sort`, `occlusion`, `diagram` and `note`, and unknown kinds, are not written at all.
- **The export warns, same as the legacy formats.** Before the download the screen lists, with counts, the items left out ("3 organizer sorts and 2 notes need the JSON file") and the fields dropped from the items that were written ("Not exported: 4 pictures, 2 sources, 5 conversion links"), and the default button is "Save as JSON". The warning is computed by comparing the set with what the CSV reader gives back, so it cannot disagree with what really happens.
- Legacy readers stay forever and are tried first by header: `front,back` (flashcards), `question, option n, correct, explanation` (quiz), single column of `[[ ]]` lines (fill-in). "Export as flashcards CSV / quiz CSV / fill-in CSV" remain as buttons built on the same core; before the download the screen lists what that smaller format will drop.

### 3.5 Conversion rules

Which move is safe depends on the kinds. Legend: **L** lossless, **D** needs a default the student sees and can change, **X** cannot (and the screen says why).

| From to | Rule | Class |
| --- | --- | --- |
| `term` to `mcq` | stem = front; correct choice = back; 3 distractors = other cards' backs from the same set, compared after normalising (case, spacing, punctuation, as `pickChoices` in `src/islands/learn.ts` does): any back equivalent to the correct answer is excluded and duplicates are dropped. Needs 3 distinct distractors; a card without them is not converted and is listed in the report ("2 cards had too few different answers to make choices"). Distractors are chosen at convert time and stored. | D |
| `term` to `cloze` | If `blank` is set: `back` with that word marked. Otherwise `front: [[back]]`, shown for confirmation. | L with `blank`, else D |
| `term` to `sort` | Group by identical `back`; needs 2 to 4 groups and 4 to 12 cards. | D, often X |
| `term` to `occlusion`, `diagram` | Needs a picture or layout the card does not have. | X |
| `mcq` to `term` | front = stem; back = the correct choice text (joined with `; ` for multiple). Distractors and rationales go to `ext.fromMcq` so the original is still in the set. | D |
| `mcq` to `cloze` | Only a single-answer question whose answer is 1 to 3 words: `stem` + `[[answer]]`, wrong choices become `distractors`. | D, else X |
| `mcq` to `sort` | Not defined. | X |
| `cloze` to `term` | One card per blank: front = text with `____`, back = the word. Alternatives become part of `back` after `; or `. | D (count changes) |
| `cloze` to `mcq` | A cloze with one blank: stem = text with `____`; choices = word + `distractors`; if fewer than 2 distractors, pad from other clozes' answers, else cannot. | D |
| `sort` to `term` | One card per entry: front = text, back = group name. | L (reverse is a D, see above) |
| `sort` to `mcq` | "Which group does `text` belong to?"; choices = the groups. | L |
| `occlusion` to `term` | Not in v1. A card front can only reference a whole picture, and the unmasked picture often shows the answer (for example `house.svg` prints "roof" and "door"); several mask groups on one picture would also give identical fronts. Converting needs a per-card masked view (picture + the asked mask highlighted + the other masks hidden), which a later version can add as an optional `masked` field on `term`. Until then the conversion report says "Label it sets stay in Label it". | X |
| `occlusion` to anything else | Not defined. | X |
| `diagram` to `term` | Not automatic. Offer "make cards from linked shapes" (front = source shape text, back = target shape text); the student picks which links. | D (student-led) |
| `note` to `term` | "Make cards from this selection" (student-led). | D |
| `term` to `note` | A two-column table block. | L |
| `math` `quiz` or `is-this-safe` to `mcq` | `order` rows and the art note become the stem; choices and the right index map straight across; `feedRight`/`feedWrong` or `why` become `rationale`. | L (sample) |
| `math` `step-builder` to `mcq` | Stem = the order and the given factor; choices = the tray's factors written as text (`factorText`); answer = `rightFactor`. The factor structure is not kept. | D |
| `math` `pump` to `cloze` | "Rate = `[[x]]` mL/h" or "`[[x]]` gtt/min" with the answer computed by the engine's own formula and rounding setting (`lib/math-board/rounding.ts`). | D |
| `math` `measure-it` to `term` | front = the order line and syringe size, back = the target volume. The syringe drawing is lost. | D |
| `case` step of kind `pick-supply`, `pick-patient`, `pick-time`, `pick-syringe`, `pick-choice` to `mcq` | One question per step: stem = prompt plus the order line; options become choices. Clock faces and syringe pictures become text. | D |

Every converted math or case item must be answerable on its own: its front or stem carries all the givens the original screen shows for that step (the order with dose, route and frequency; the label's strength, concentration and volume; supply limits such as "do not split"; the answer's unit), written out by the converter from the item's own data (for example `inj-samplamide-draw` becomes "Order: 1,750 units. Vial: 5,000 units/mL. How many mL do you draw up?" with the answer "0.35 mL"). A step whose givens can't be written as text (a picture-only step such as `pick-site` or `check-label`) is refused and listed in the report, never converted without them.
| `case` step of kind `draw-dose`, `count-tablets` to `term` | front = the prompt, back = the target; the picture is lost. | D |
| `case` step of kind `pick-site`, `check-label` | Need the body figure or the drug label picture. | X (no text form) |
| `mcq`, `term`, `cloze` to `math` or `case` | Not defined; the engines need structure these kinds do not have. | X |

Limits on conversion (every conversion is validated against the target). A conversion never produces a set that fails import. Each conversion runs the **target kind's schema and limits** on every item it creates, not the source kind's. Examples: a card `back` may be up to 1,200 characters but an `mcq` choice is capped at 300 and a `cloze` text at 500; a quiz question may have 8 choices but an item bound for the bank has at most 5. An item that would break a target limit is **not truncated**. It is left out of the converted set and listed in the report ("3 cards were too long to become choices", with the card text and the limit), and the student can edit the source item and convert again, or choose "Convert the rest". Generated choices are always distinct after normalising, and exactly the choices marked correct match the source answer. The test is a property test: for any source set, `validate(convert(set, target))` returns no problems, and `converted + defaulted + refused + tooLong` equals the number of source items.

How the screen says so. The "Study as..." and "Convert..." dialogs use the same plain headings, and the counts are real: "These 18 carry over", "We filled in 6 (review them)" with the list and an edit button for each, "These 3 cannot become flashcards because they have no written answer", and "These 2 are too long for a choice (limit 300)". Items that cannot or should not move stay in the set: that is the default for both lists. A mode that cannot use some items shows "This set has 5 items this mode cannot use. They stay in your set." There is no silent drop and no "converted 20 of 27" without a list.

### 3.6 Round-trip guarantees

1. JSON: `parse(serialize(set))` deep-equals the set after canonicalization (fixed key order, NFC text, LF line ends, items in file order, ids kept, `ext` and unknown kinds kept). Tested with a seeded random set generator in plain Vitest (no new dependency), 1,000 sets per run, plus golden files.
2. CSV: for a plain set (only `term`, `mcq` and `cloze` items, none with `ext`, `derivedFrom`, `image`, or `sources[]` details), `parse(serializeCsv(set))` equals the set, including title, ids, tags, scope and status. For any other set the CSV is explicitly lossy: the export reports every dropped item and field, and a test asserts that the warning lists exactly the difference between the set and what the CSV reader returns (no silent loss, no false alarm). The test also feeds every legacy CSV through its reader and checks the result against the golden `.cueory.json`.
3. Every existing sample in `content/` is converted by an adapter and checked against the old file it came from (fields, counts, ids). A sample that does not round trip fails the build.
4. A file newer than the reader (`version` above the reader's) is refused with a plain message; an older one is migrated by chained pure functions `migrate_n_to_n+1`. Fields the reader does not know are kept in `ext`.
5. Import never runs a file's content: text is plain; assets must be a same-site path or an embedded picture under the cap; any HTML-looking text is stored as text.
6. Import and export are all local in the browser (as today); nothing is uploaded unless the student saves a set to their account (section 3.9).

### 3.7 Size and validation limits

The set format uses the loosest limit any mode has today; each mode then applies its own display limit and says so.

| What | v1 limit | Notes |
| --- | --- | --- |
| File size | 8 MB (JSON), 2 MB (CSV) | Today 0.5 MB to 2 MB depending on the mode. |
| Items per set | 2,000 | Quiz view still stops at 100 questions per quiz; fill-in view at 300 lines. |
| Embedded pictures | 25 per set, each at most 2,000,000 characters as a data address, 1280 px longest side | Same as Label it today. Pictures a set shares publicly must be same-site paths. |
| Strings | as in the kinds table (stem 1000, choice 300, rationale 600, front 600, back 1200) | The bank's database limits (1000/300/600) are the ceiling for `mcq`. |
| Choices | 2 to 8 in a file; 2 to 5 when sent toward the bank | A quiz question with 6 to 8 choices stays in the set; the screen says it cannot go to the bank. |
| Ids | `[A-Za-z0-9._-]`, 1 to 64 | Unique per list. |

Validation returns a list of `{path, code, message}` problems in plain words (the style of `organizer.parseSet` and `quiz.problemsOf`), never throws on the first one, and the import dialog shows the first 20 with a count. Over-limit items are reported, not truncated.

### 3.8 Relation to the private question bank (`lilchristxan/cueory-questions`)

The bank is the review-batch pipeline of `docs/BATCHES.md` and the tables `items`, `item_versions`, `item_choices`, `item_answers`. This section describes the mapping from public documents only; no real question, key or rationale is copied here or into the repository.

| Bank | Study set `mcq` |
| --- | --- |
| `item_id` | `id` (kept as the id; the id is not secret) |
| `stem` | `stem` |
| `choice_a` to `choice_e` | `choices` with ids `a` to `e` |
| `type` `single` / `sata` | `answerType` `single` / `multiple` |
| `key.csv` `answer` | **never in a file or the browser for real questions** (see below) |
| `rationale`, `rationale_a..e` | **never before an attempt**; after an attempt they arrive from `check_answer` and are shown, not stored in the set |
| `concept_id`, `concept` | `scope.module` / `tags` (`concept:...`) |
| `thinking_level`, `technique` | `tags` (`thinking:apply`, `technique:flashcards`) |
| `fact_ids`, `source_ids` | `sourceIds` (the set's `sources[]` carries title, `https://` url, license) |
| reviewers, verdicts, notes | never in a set |

Rules that make the mapping safe:

- A bank-backed item in a set has `answer` and every rationale omitted and a flag `checked: "remote"`. The player sends picks to `check_answer`; the shell is unchanged.
- A bank-backed item always carries both `bank.itemId` and `bank.versionId` (the published version UUID that `remoteChecker` in `src/islands/questionsremote.ts` and `checkArguments` in `src/islands/checkanswer.ts` require), and the stem and choices in the file are exactly that version's. Import never swaps in the latest version: if the stored version is no longer published, the item is kept but marked "retired" and is not checkable (shown with "This question was updated; open the current version" when a newer one exists), never re-paired with different choices.
- A student's export of a set that includes bank items writes only stem and choices (and their own notes and progress), never answers or rationales.
- `author.origin: "bank"` is accepted only from the server. Import ignores that value in a file, so a file cannot pose as a reviewed question.
- Samples in `content/` stay `sample: true`, `status: sample`, everyday questions only (D-33, D-45).
- **Math and cases (D-219).** Public `math` and `case` items are labeled samples only (`content/samples/math-practice.json`, `math-cases.json`: made-up drugs and patients, "held for nurse review"). Their `solution{}` is in the file only when `sample` is true. Real math and case content is never in this repository or in a study-set file: it lives in the private content store and the database, reaches a student through the same kind of permission-checked path as `check_answer`, and a real item in a set carries `checked: "remote"` and no `solution{}`. Choice-like real math questions map onto the bank as single-answer `mcq` rows; interactive steps (draw a dose, count tablets) have no bank form today, so a check path for them is a separate server task with its own approval and is not part of this proposal. Until it exists only samples play. Importing a file never creates a real item.
- The batch CSVs and checker (`scripts/` and `check-batch`) are not changed; a later adapter can read `items.csv` into `mcq` items for authoring in the private store only.

### 3.9 Relation to the notebook database (`docs/proposals/notebook-clips.md`)

The notebook design is approved by Christian and remains its own design (`notebooks`, `pages`, `clips`). This proposal does not change those tables.

- A `note` item is a notebook page. Field by field:

| Notebook today (`NotebookPage`, `NotebookBackup`) | Approved database (`notebook-clips.md`) | Study-set `note` |
| --- | --- | --- |
| page `id` (not in the backup file) | `pages.id` | `id` |
| `title` | `pages.title` | `title` |
| `courseId` (`fundamentals`, `med-surg-1`, `anatomy-lab`) | `pages.notebook_id` then `notebooks.course_id` (`kind` `course`, or `lab` for `anatomy-lab`) | `courseId` on each note, so one set can hold notes from several courses |
| `parentId` (one level) | `pages.parent_id` | `parentId` |
| `trashed` (the Trash; the backup file leaves trashed pages out) | `pages.trashed_at` | `trashed` and `trashedAt`; a trashed parent trashes its children, as `trashPage` does |
| `doc` (editor JSON or null) | `pages.doc` | `doc` |
| clip source (only inside the page's blocks today) | `clips.source_path`, `clips.source_title` | `provenance{path, title}` |
| backup `version`, `exportedAt` | not stored | `ext.notebookBackup{version, exportedAt}` |

- **Backup round trip.** Importing a `NotebookBackup` v1 file produces one `note` per page, in file order, with the page's `title`, `courseId` and `doc`, `trashed:false`, no `parentId` (the backup has none) and generated ids `note-1`, `note-2`, and so on in order. Writing those notes back in the backup shape gives the same `pages` list: same titles, same course ids (a mixed-course backup keeps each page's course), same documents, same order, with `version` and `exportedAt` restored from `ext`. Test: every fixture in `tests/unit` for `io.ts` plus a mixed-course fixture (all three course ids) round-trips to identical JSON. Two things are not exact by design: a page whose `courseId` is not one of the three is placed in the default course on import (what `importNotebookJson` does today), and a trashed or child note has no place in the old backup shape, so exporting to the old shape leaves trashed notes out (as `exportPagesJson` does) and lists child notes as top-level pages with the warning "pages under another page were flattened". The study-set JSON has none of these limits.
- **With the database.** When the notebook database ships, a signed-in student's notes live in `pages` and are not copied into `study_sets`. A study set export builds its `note` items from `pages` (course from the notebook row, `trashed` from `trashed_at`), and an import writes them back through the same save function, so the study-set file and the database agree on course, parent and trash. This proposal changes none of the notebook tables.
- **Bookmarks and saved-question folders (D-217).** Account only, stored in the database, and not available when signed out. This extends the approved notebook database as a follow-up pull request after the notebook database pull request merges (it needs Christian's approval again as a database change, label `needs-christian`). Sketch: `question_folders` (`id`, `user_id`, `name` up to 80, `parent_id` null, one level like pages, `created_at`) and `question_bookmarks` (`id`, `user_id`, `folder_id` null, `item_ref text` (a sample item id or a bank item id: a reference only, never question text, choices or answers), `set_ref text null`, `source_path`, `source_title`, `created_at`, unique on `(user_id, item_ref)`), both with row-level security on `user_id = (select auth.uid())` plus a parent-ownership check, `on delete cascade` from `auth.users`, covered by export-my-data and delete-my-account, and one more phrase on `/privacy` ("the questions you bookmark"). A bookmark opens the item again through the normal question path, so no answer ever sits in the bookmark row.
- Saved clips stay in the notebook. "Make cards from this selection" creates `term` items in a study set with `provenance` set, so a card can say where it came from.
- Storage for study sets would be one new table (`study_sets`: `id`, `user_id`, `title`, `doc jsonb` with a size check, `updated_at`), row-level security like `pages`, saved through a `security invoker` RPC, with delete-my-account cascade, export-my-data and one sentence on `/privacy`. That is a database change, so it is not in this proposal's pull requests; it needs Christian's approval, which he asked to be requested once the format settles (D-218). Until then `fillInStore`, `quizStore` and `notebookStore` converge into one `studySetStore` with `persists:false`, and the downloaded file is the save.
- The same file is the offline fallback Christian asked for in the auto-save work: when a save fails, "Save to your computer" writes the study-set JSON, and importing it later restores the set.

---

## 4. Phased pull-request plan

Marking: **G** = safe for Gemini workers (pure TypeScript, Vitest only, no browser or visual test, no config or workflow change). **C** = needs Claude or Codex (React, Playwright, screenshots, Astro config, or a sensitive path). Every pull request is small, one topic, aimed at `staging`, with its own tests, and adds one note file under `docs/status/in-review/`.

| # | Pull request | Tests | Who |
| --- | --- | --- | --- |
| P1 | `src/study-set/types.ts` and `validate.ts`: types, limits, problem list (hand-written validators in the style of `organizer.parseSet`). | Unit: every limit boundary, every error code. | G |
| P2 | `src/study-set/csv-core.ts`: one RFC 4180 reader/writer with delimiter detection and the formula guard. The three existing parsers become thin wrappers; their existing tests must pass unchanged. | Unit: existing csv tests + new golden cases (BOM, CRLF, quotes, `=` cells). | G |
| P3 | `src/study-set/json.ts`: canonical serialize/parse, `migrate` chain (empty for v1), `ext` preservation. | Unit: round trip on 1,000 seeded random sets; unknown kind and unknown field survive. | G |
| P4a | Adapter: flashcards `Deck` to and from a set (`term`). | Unit: golden against `content/cards/*.json`. | G |
| P4b | Adapter: practice quiz `Quiz` to and from a set (`mcq`), including title, ids and explanation, and an optional `answerType` on the quiz's `Question` so a one-answer select-all question keeps checkboxes. | Unit: golden against `content/samples/templates/practice-quiz.csv`; a one-correct `multiple` item draws checkboxes and scores as select-all. | G |
| P4c | Adapter: fill-in lines and lesson fill-in items to and from `cloze` (many blanks, alternatives, distractors). | Unit: golden against `content/fill-in/*.json`. | G |
| P4d | Adapter: organizer sort set to and from `sort`; sample questions (`content/questions`) to and from `mcq` (`sata` to `multiple`). | Unit: golden against the two content folders. | G |
| P4e | Adapter: notebook `NotebookBackup` v1 to and from `note` (course, parent and trash as in 3.9). | Unit: round trip of `io.ts` fixtures and a mixed-course fixture. | G |
| P5 | `src/study-set/convert.ts`: the conversion table of 3.5 as pure functions returning `{converted, defaulted, refused, tooLong}` with reasons; every created item is validated against the target kind's limits (3.5). | Unit: one test per table row; "no silent drop" invariant (counts add up). | G |
| P6 | `src/study-set/csv.ts`: the set CSV of 3.4 (`term`, `mcq`, `cloze` only) plus the legacy header detection, the three "export as" shapes and the computed "not exported" warning. | Unit: round trip; every legacy CSV in section 1.4 reads as the table says. | G |
| P4f | Adapter: math practice problems (`lib/math-board/problems.ts`) to and from `math` items, answers in `solution{}`, sample items only. | Unit: golden against `content/samples/math-practice.json`; test that a non-sample item never carries `solution`. | G |
| P4g | Adapter: case studies (`lib/medkit/types.ts`) to and from `case` items, copying in the referenced `patients` (with distractors), `labels` and `rights` so each item stands alone. | Unit: golden against `content/samples/math-cases.json`; every reference resolves; `CaseStudy` plays an imported item with no sample data bundled. | G |
| P5b | Conversion rules for `math` and `case` (patient-choice text comes from the item's own `patients`) into `mcq`, `cloze` and `term` (the rows added in 3.5), with the target-limit check. | Unit: one test per row; "converted sets always pass `validate`" property test. | G |
| P7a | Adapter: Label it content (percent) and editor shapes (fractions) to and from `occlusion`, with `answer` filled from covered text. | Unit: golden against `content/label-it/*.json` and `templates/lesson-board.json`. | G |
| P7b | Adapter: diagram model to and from `diagram` (JSON only). Embedding pictures (file reading, scaling) is separate. | Unit | G |
| P7c | Picture embedding for `occlusion` (read, scale to 1280 px, cap) shared by Label it and the quiz builder. | Unit for the cap math; Playwright for the browser path. | C |
| P8 | Content seeds: `content/samples/study-sets/*.json` generated from the existing samples; build-time validator; `docs/CONTENT-FORMAT.md` updated; Astro collections read the new files. | Unit + `npm run verify` | C |
| P9 | One import/export dialog (`StudySetDialog`) used by flashcards, quiz, fill-in and notebook, replacing four dialogs; shows the three-heading report of 3.5. | Playwright + axe; keyboard and tap paths. | C |
| P10 | "Study this set as..." switcher: open one set in cards, learn, quiz, fill-in, label it, organizer sort, using P5. Matching stays hidden. | Playwright | C |
| P11 | `studySetStore` (replaces the three stores; `persists:false`) and the "save to your computer" file path used by the offline/auto-save work. | Unit + Playwright | C |
| P12 | Database: `study_sets` table, RPCs, RLS tests, export-my-data and delete-my-account coverage, `/privacy` sentence. Label `needs-christian`. | RLS tests with a second user | C and Christian |
| S0 to S10 | The question-shell steps of section 2.5. S0 (the math flag pop-up) goes first, before everything else in the plan, S1 to S6 can follow right after, S7 waits for `task-board-toolbar-v2` to merge, S8 follows S5, S9 waits for the bookmarks database follow-up. | Playwright screenshots per surface | C (S1 is G) |
| P13 | Remove the old per-mode code paths after two releases (legacy readers stay forever). | Existing suites | C |

Order: S0 (the math flag) first; then P1, P2, P3 (everything in Part B depends on them); P4a to P4g in parallel; P5, P5b, P6; then P8 to P11 (Christian has answered the decisions below; the study-sets table, P12, waits for the question in D-218). S-steps run on a separate track from P-steps; they touch different files except `QuestionChoices` (S2), which the quiz taker adopts in S8.

---

## 5. Decided by Christian, 2026-12-18

Christian answered the six open questions one by one. They are recorded in `docs/DECISIONS.md` as D-214 to D-219 (the numbers are the next free ones at the time of writing; the director's batch can renumber them).

| # | Question | Decision | Recorded as |
| --- | --- | --- | --- |
| 1 | The one shared file | A "Cueory study set" file (`.cueory.json`, lossless) plus a CSV (exact for cards, questions and fill-in; it warns about anything else it leaves out). | D-214 |
| 2 | Which screens get the writing board | Every study screen, including flashcards, practice quiz, label it, organizer sort and the locked pre-test (not only question screens). Part A has two layouts and the S8 steps. | D-215 |
| 3 | The flag on math pages | Switch from the email link to the shared flag pop-up now, as the first shell step (S0). | D-216 |
| 4 | Bookmarks and folders | Account only, stored in the database, no device-only phase; signed-out students cannot bookmark. A follow-up to the notebook database, built after its pull request merges. | D-217 |
| 5 | Database table for study sets | Ask Christian once the format settles, after the first conversion phases (P1 to P6) have merged. | D-218 |
| 6 | What version 1 covers | Also math practice and case studies (they can export to and convert into the other tools). Games stay out, matching stays hidden. Real answer keys stay out of the public repository: public samples only, real content through the private bank and a server check. | D-219 |

Still to come: the one question in row 5, to be asked after P6 merges, and the approval of the bookmarks migration (row 4), which goes to Christian as its own `needs-christian` pull request.
