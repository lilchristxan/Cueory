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

## Question blueprint

[question-blueprint.csv](question-blueprint.csv) is a machine-readable plan for drafting practice questions: one row per
lesson (351), with a `concept_id` (`ms-` + lowercased lesson id + a short slug of the lesson title, at most 80 characters),
an `item_id_prefix` (the lesson id, so drafts are named `U03-T02-L01-001`, `-002` and so on), `target_items`, one
`target_<level>` column per thinking level (remember to evaluate) and `target_sata` (select-all-that-apply). It is
structural only: ids, counts and labels, no clinical facts.

The targets are editable defaults, not policy. Today every lesson has 10 items (remember 1, understand 2, apply 4,
analyze 2, evaluate 1), 2 of them select-all-that-apply. Christian can change the numbers in `DEFAULT_TARGETS` in
`scripts/question-blueprint.ts`, then regenerate.

Regenerate after the lesson map or the defaults change (a unit test fails if the CSV is out of date):

```
npx esbuild scripts/question-blueprint.ts --bundle --platform=node --format=esm | node --input-type=module - --write
```
