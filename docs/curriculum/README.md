# Med-surg lesson map

The master list of lessons Cueory will build, in the order they build on each other: ADPIE and the NCSBN clinical
judgment model first, then body systems, pharmacology threads, advanced med-surg (critical care and emergencies),
mental health, and exit-exam readiness.

- `medsurg-lesson-map.drawio` is the picture. Open it at app.diagrams.net (File, Open from, Device). Left to right:
  unit, topic, lesson.
- `medsurg-lesson-map.csv` is the same list as data: 19 units, 93 topics and 351 lessons, one row per lesson, with a
  stable `lesson_id` (for example `U03-T02-L01`). The `status` column starts at `not started`.

## Rules for using it

- This is an outline of topics only. It contains no clinical facts. Lesson content comes through the content pipeline
  (source brief, reviewers, approval) and never straight from this file.
- Keep `lesson_id` values stable. Add a new lesson at the end of its topic, or add a new topic, rather than renumbering.
- Higher-risk topics (first actions, dosing, emergencies, delegation) wait for a qualified reviewer even when the lesson
  is otherwise ready (docs/BATCHES.md and the content review policy).
- Exam weighting numbers in the picture come from the NCSBN RN test plan (2023). Check the current plan before quoting
  them anywhere public.
- Suggested build order: units 00 and 01 first (every later lesson leans on them), then the systems in the order shown.
- [med-math-course-map.md](med-math-course-map.md) and [med-math-course-map.csv](med-math-course-map.csv): the planned structure of the nursing math course (skeleton only, no clinical facts).

## Curriculum draft 4 (med-surg I)

Med-surg I is moving from the 19-unit map above to curriculum draft 4: modules M00 to M17 and block ids like `M05-L02`.
The private question bank uses the same block ids.

- `content/curriculum/blocks-v4.csv`: one row per block (track, course, module, module title, block id, block title, scope, tags, default wave, retired, pointer). Med-surg I is the rows whose course is "Med-Surg I". Retired rows are skipped (their ids stay reserved). Pointer rows (for example M03-L08, which points to the Med Math course) are kept by the loader but are not lessons, so the map adapter leaves them out.
- New lessons are filed under draft 4 ids: `content/lessons/m05-l02.json` (lesson field `M05-L02`), served at `/learn/m05-l02`. An unknown, retired or pointer id fails the build with the closest id.
- `content/curriculum/objectives-pilot-v4.csv`: pilot learning objectives, each tied to a block id.
- Loader: `src/lessons/curriculum-v4.ts`. `parseCurriculumV4(blocksCsv, objectivesCsv)` returns the ordered modules and blocks plus a `problems` list (it never throws). `toMapUnits(modules)` gives the same shape the legacy map uses, so the course guide works unchanged. Unit id = module id (`M05`), topic id = `M05-T01`, lesson id = block id.
- Tests: `tests/unit/curriculum-v4.test.ts` check the real files.
- Next: the site switches its med-surg I course pages to this loader. The legacy map stays in the repository until then.
