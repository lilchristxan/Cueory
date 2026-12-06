# task-copy/learning-sentence-case

status: in review (pull request into staging; Christian approves any merge). Learning pages now use sentence case and proper punctuation (Christian, 2026-12-01): /learn/** (Nursing Math course, units, lessons, practice, worksheets, scratch board labels and feedback), med-surg study pages, anatomy study screens, study modes, flashcards, questions, the courses list, lesson navigation, the progress page, and the sample course labels in content/samples. Course, module and lesson names use Title Case. The building notice and the support line are now sentence case on every page.

decision: D-pending Learning pages use sentence case and normal punctuation, with Title Case for course, module and lesson names; marketing pages (home, about, support, legal, 404), games and the "cueory" logo keep the lowercase voice of D-47. Reason: Christian's 2026-12-01 brief ("proper punctuation and grammar on all learning pages"). The building notice and support line, which sit on every page, are sentence case everywhere.

Notes for the reviewer:
- Only case and punctuation changed; wording and numbers are untouched. Where a lowercase string is a protocol or data value (server error text, status ids, `kind` and technique names, rpc messages) it was left lowercase on purpose.
- The home carousel shares `src/config/modes.ts` with the lesson page, so the config stays lowercase (home voice) and the learning page capitalizes at render time (`src/lib/sentence-case.ts`).
- Straight apostrophes were kept (the code base uses them); only case and sentence punctuation changed.

Update 2026-12-05 (merged staging): the unit pre-test (/learn/pretest/[unit], unit-page badges and summary), per-lesson links and the board's phone menus use the same rules. Med-Surg unit, topic and lesson names show in Title Case and learning objectives as sentences with a closing period, applied when the curriculum loads (`src/lib/title-case.ts`; the CSV files are unchanged). Lesson links read "Practice questions". The pre-test intro lost its "it only decides where to start" sentence and the saved note lost its unit-page sentence. `tests/e2e/course-copy-case.spec.ts` fails if a course page heading, button or link starts lowercase.
