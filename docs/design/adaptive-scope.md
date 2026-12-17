# What Cueory's adaptive learning does for students, and what it doesn't

Written for Christian. Every statement points to the file it comes from. Where a number is a starting guess rather
than something a source fixes, it is marked **unverified**: it is meant to be tuned. This page is a summary; the
details are in [module-mastery-path.md](module-mastery-path.md), [adaptive-learning.md](adaptive-learning.md) and
[adaptive-account-data.md](adaptive-account-data.md).

## 1. The student's journey through med-surg I

The course map is the lesson list: 19 units, 93 topics and 351 lessons, each lesson with a stable id such as
`U03-T02-L01` (`docs/curriculum/README.md`). Inside one lesson (a "module"), the path has seven stages
(`module-mastery-path.md`, "The path"):

```
course map:  unit -> topic -> lesson
                               |
   1 input -> 2 practice -> 3 diagnostic -> 4 adaptive practice -> 5 ready
   (video,    (each         (short quiz,    (chosen for you,        (practice test
   reading)    technique     all concepts)   weakest first)          offered)
               once)                                                  |
                                          6 deeper (optional) <-------+
                                          (analysis, evaluation)      |
                                                         7 module exam <
                                                               |
        spaced review (cards come back when due) -> course picture
```

- **Input:** watch the video and read; both marked done.
- **Practice:** one round of each technique the module has (flashcards, label it, matching, fill in the blank,
  learning questions).
- **Diagnostic:** the quiz after practice.
- **Adaptive practice:** until every concept is shown at remember, understand and apply.
- **Ready:** the practice test is offered. The student chooses to take it now or go deeper first.
- **Deeper (optional):** analysis and evaluation questions, mostly cases.
- **Module exam**, then the **course picture** (below).

Stages are recommendations, never locks. A student can open any part at any time and it still counts
(Christian, 2026-11-03, `module-mastery-path.md`).

Spaced review runs alongside. A card comes back on the first day its predicted recall is at or below 80%, at least
1 and at most 14 days out (`adaptive-learning.md`, "When a card comes back"; `scheduler.ts`). The older review ladder
of 1, 3, 7 and 14 days is still in the code (`src/islands/review.ts`).

The **course picture** shows how many modules sit at each stage, how many concepts are shown at each thinking
level, and the next module to open. It is a count of what has been shown, never a grade
(`module-mastery-path.md`, "What the pages can say").

## 2. What adapts, and from which signals

The engine looks at five kinds of signal. All numbers are in `src/islands/adaptive-learning/module-path.ts`
unless noted.

| Signal | How it is used | Starting numbers |
| --- | --- | --- |
| **Answers** (right or wrong) | Build a belief about each concept at each level. Only the last 20 direct answers are kept. | Window 20 (unverified, `RECENT_WINDOW`) |
| **Thinking level** | Each item is remember, understand, apply, analyze or evaluate. Practice goes lowest level first. | Gate for "ready": understand and apply |
| **Technique weight** | A right answer counts more or less depending on the technique. | Flashcards, matching 0.5; label it, fill in the blank 0.75; learning questions, diagnostic 1.0; practice exam 1.25; case questions 1.25 (unverified) (`EVIDENCE_WEIGHT`, `SOURCE_WEIGHT`) |
| **Guesses and slips** | A right answer with fewer answer options counts less (3 options 89%, 2 options 67%; unverified). One miss after four or more right in a row counts as half a miss (`SLIP_RUN`, `SLIP_MISS_SHARE`). A cue halves a right answer; a timeout is a miss. | as listed |
| **Recency and retention** | Each answered item has a card memory (`memory.ts`): it starts with a 3-day half-life, grows 60% for a right answer on a later day and halves on a miss, kept between 1 and 120 days. When all cards at a level are overdue, that level drops one status until reviewed. | Recall target 80% (`RECALL_TARGET`) |

A right answer at a higher level also gives half credit to the lower levels of the same concept (`TRANSFER_SHARE`),
but that credit alone can never make a level sufficient. Repeating the same item adds nothing to the evidence.

**Status words.** Each concept at each level is shown as not started, gap, developing, sufficient or strong. A level is
**sufficient** when its 10th-percentile lower bound is at least 0.70, it has at least 3 units of direct evidence, it
has a first-try right answer on an unseen item, and the last two answers were right (`SUFFICIENT_LOWER_BOUND`,
`SUFFICIENT_EVIDENCE`). Strong needs 0.80 (unverified). In practice, six ordinary right answers reach sufficient
(`module-mastery-path.md`). Students see the word, an icon and an evidence count, never a percentage.

**Decisions these drive:**

- **Next step.** Due review first; then the lowest level, a concept just missed, then module order; the best-fitting
  technique, never the same one more than twice in a row; the same concept is not offered three times running.
  The student is always told why ("due for review", "you missed this recently", and so on).
- **Calibration.** The diagnostic sets a *starting* status for each concept. It cannot make a level sufficient on its own.
- **Review timing.** Set by the card memory above; a miss brings a card back the next day. If an exam date is
  entered, long gaps are pulled in to at most the day before it.
- **Break suggestions.** Practice comes in sets of 5. After 4 sets, or when results fall across three sets in a row,
  the page says it is a good place to stop (`momentum.ts`: `SET_SIZE`, `SETS_BEFORE_BREAK`, `TIRED_DROP`).
  The daily goal starts at one set and grows by one for each 7 days of streak, to a maximum of 4 (`dailyGoalSets`).

## 3. What it never does

- **Predict an exam score or a chance of passing.** Christian decided this (D-36, `docs/DECISIONS.md`): a rule can
  be explained to a student, and there is no data that could back a prediction.
- **Lock anything.** Stages are recommendations, and the practice exam is never locked
  (`module-mastery-path.md`).
- **Punish a missed day.** The streak absorbs 2 rest days in any week (`REST_DAYS_PER_WEEK`), and a student is never
  told a streak is about to be lost. The design also rules out guilt notifications, rewards for time spent, and public
  leaderboards.
- **Write or judge clinical content.** The engine only sees right or wrong and tags; it never receives the student's
  typed answer or the question text (`adaptive-learning.md`, "What the device remembers"). Clinical content comes
  only from Christian's reviewed batches (`CLAUDE.md`, rule 5).
- **Track across sites.** The project rule is no cross-site trackers (`CLAUDE.md`, rule 2). The engine imports no
  browser or network code (`adaptive-learning.md`, "Validation and release boundaries").

## 4. Guests and accounts

- **Guests** can use real cards, fill-in and sorting. Practice questions are account-only (D-130; D-86). Per the
  module design, guests keep the video, reading and active techniques, with an invitation to sign up at the
  diagnostic.
- **Accounts** are needed for adaptive quizzing: the diagnostic, adaptive practice, deeper track, module exam and
  course picture. Christian decided this on 2026-11-28 ("Adaptive quizzing is for students with an account",
  `module-mastery-path.md`). Question answers are checked on the server and the engine receives only right or wrong
  (D-33, D-86).
- **Public accounts are currently closed** (`adaptive-account-data.md`; `/privacy`).

**What is stored today.** A guest's progress stays in their own browser and can be viewed, downloaded or forgotten on
the progress page (D-69; `/privacy`). Signed-in spaced review saves to the student's own `review_state` rows
(D-87; `reviewsync.ts`). The privacy rule is: email, display name, onboarding answers, study progress, Google
sign-in details and sign-in sessions, and nothing else (`CLAUDE.md`, rule 2).

**Proposed, not built.** Saving module evidence for accounts would add records of accepted activities, items shown,
a checkpoint per module and a row per concept and level. They would keep ids and outcomes only: no prompts, answer
keys, typed answers, email, names or device identifiers. They would be deleted with the account or on "forget my adaptive
progress", and included in export. This waits on Christian's approval (`adaptive-account-data.md`).

## 5. What content must carry

Every item needs four tags: a module id, a **concept**, a **thinking level** and a **technique**
(`module-mastery-path.md`, "What each content item must carry"). Without them the engine cannot say what an answer
shows. For a published module, the build also checks item ids against an approved, answer-free list
(`adaptive-learning.md`, "Module path and course map"). Techniques fit certain levels: for example, only case
questions fit "evaluate" (`TECHNIQUES_FOR_LEVEL`). A level with no suitable items shows as "no content" and is never
counted as ready.

## 6. Built today, and next

**Built** (`module-mastery-path.md`, "What is built"; `adaptive-learning.md`, "Progress log"):

- The rules for stages, status words, calibration and next step, with tests (`module-path.ts`).
- Momentum rules: sets, moments, break suggestion, streak, daily goal (`momentum.ts`).
- The memory model, scheduler, session cap of 20 and on-device progress format.
- A simulation comparing the old and new rules, and a hidden sample preview at `/preview/adaptive-learning` on locked
  staging.
- The Learn connection, switched **off**, limited to the labeled study-skills deck (`src/lessons/adaptive-gate.ts`).

**Next, in order:** tune the starting numbers against real use (the simulation says the defaults are slow to reach
"ready"); a hidden preview walking one sample module through all seven stages; the content columns in the Excel
template; database tables for evidence, with export and delete; the module page and course page. There is no module or
course page in the site yet.

## Open decisions for Christian

| Decision | Recommended default |
| --- | --- |
| Turn on the "fast track" (a perfect diagnostic skips adaptive practice)? | Leave off. The practice exam stays open either way. |
| Approve the account-only storage design and its database change? | Approve the design; keep collection off until its listed checks pass. |
| Keep adaptive evidence until the student forgets it or deletes the account? | Yes, after backup retention is verified and the privacy page is updated. |
| New privacy-page wording for adaptive progress | Approve when the tables exist; draft it then. |
| Turn on the Learn switch for the labeled sample on staging? | Yes, on locked staging only. |
| Are sets of 5, 4 sets before a break and 2 rest days a week right? | Keep; check them on staging. |
| Wording of the short "moments" (clean set, comeback, good place to stop) | Build with plain drafts, edit later. |
| An optional lighter day before the exam date? | No. Keep the usual session cap. |
| Add the four content columns to the Excel template? | Yes. |
