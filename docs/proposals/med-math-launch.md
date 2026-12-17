# Proposal: loading med math questions and checking answers (for Christian's approval)

Status: proposal only, written 2026-12-17. No migration, script, workflow or page changes with this document. Nothing
here ships until Christian approves it (CLAUDE.md rule 3: database policies, secrets and deployment need his approval).
Every SQL block below is marked "not applied". It is illustrative and is not a migration file.

The case engine is pull request #1572 (branch `task-medmath/seven-rights`), open and not on staging yet. Where this
document touches cases it says "depends on pull request #1572". It describes that pull request's files as they were when
I read them and does not edit them. They may change before it merges.

## The two questions

1. How do approved med math questions and cases get from the private content repository into Supabase?
2. How is a student's answer checked by a permission-checked database function, so that no answer key ever reaches the
   browser?

## What exists today (checked against the files)

| Fact | Where |
| --- | --- |
| Med math practice today is a labeled sample. Its answers are checked in the browser or fetched as static JSON, and the files say real answers "will come from a permission-checked RPC (Task 2), never from here". | `content/samples/math-practice.json`, `src/pages/learn/math/worksheet-answers/[item].json.ts`, `src/math/worksheet-answers.ts` |
| The practice screens record right or wrong only on the device. "Nothing is sent anywhere." | `src/islands/mathadaptive.ts`, `src/math/adaptive.ts`, `src/islands/ScratchBoard*.tsx` |
| Rounding choices (six kinds of answer, each with two or three modes) are kept in the browser under `cueory-math-rounding`. | `src/lib/math-board/rounding.ts`, `src/islands/mathrounding.ts` |
| A question is an `item`; an edit makes a new `item_version` with status `draft`, `published` or `retired`. Only one version is published at a time. Choices are readable by the website only while published. The key and rationales sit in `item_answers`, which no website role can read, and an explicit restrictive policy says so. | `supabase/migrations/20261101090000_items_and_versions.sql` |
| `check_answer(item_id, version_id, picked)` is `security definer`, has `set search_path = ''`, is signed-in only, refuses a stale version with error code `55000`, limits a student to 200 checks an hour (code `54000`), records an `attempts` row and then returns `correct`, `key` and `rationales`. Grants are revoked from `public, anon, authenticated` and given back to `authenticated` only. | `supabase/migrations/20261101100000_attempts_and_check_answer.sql` |
| `record_study_events` takes up to 50 events, refuses the whole batch if one is wrong, and limits to 600 an hour and 2,000 a day. `submit_flag_with_context` goes through the same style of checks. | `supabase/migrations/20261102100000_study_events.sql`, `supabase/migrations/20261205090000_flag_page_context.sql` |
| `publish_item_version(uuid)` retires the old version and publishes the new one in one transaction. It is `security invoker` and only `service_role` may run it. | `supabase/migrations/20261102090000_publish_item_version.sql` |
| New tables and functions are locked by default; every function migration revokes `execute` from the website roles and grants it back by name. | `supabase/migrations/20261101060000_locked_by_default.sql`, `supabase/tests/database/locked_by_default_test.sql` |
| A loader for approved questions already exists: `npm run load-questions -- <bank-checkout>`. It loads only questions with status `approved`, a non-empty `verified_by` and two different names in `signed_off_by`. It refuses a checkout inside this repository, defaults to a dry run, needs `--apply` to write, needs `--production` and a second project-ref variable for the live project, takes the key only from environment variables, hides secrets in its output, is idempotent, and makes a changed question a new version. | `scripts/load_questions.ts`, `scripts/load-questions/bank.ts`, `scripts/import-batch/` |
| That loader fits only four-choice, single-answer questions with letters A to D. It keeps one source per version and drops the other sources. | `scripts/load-questions/bank.ts` (`LETTERS`, `type: 'single'`), `docs/BATCHES.md` ("Importing a passed batch") |
| Guard on guests: practice questions are account-only (D-130, which follows D-86). Christian said in chat on 2026-11-28 that guests get 10 unsaved adaptive questions, then a prompt to create an account. That is newer than D-130 (2026-11-02) and is not recorded in `docs/DECISIONS.md`. The two statements conflict and need reconciling, which is Christian's decision. `accountsOpen` is `false` in `src/config/site.ts`, and accounts open a few days after launch. | `docs/DECISIONS.md` D-130, `src/config/site.ts` |
| Adaptive progress already has account tables students write themselves, with row-level security and column grants. | `supabase/migrations/20261129120000_adaptive_progress.sql`, `docs/design/adaptive-account-data.md` |

Not verified: the shape of the private repository's files beyond "JSON with a status, two sign-offs and sources" (by
design), anything about the case engine, and whether `scripts/load_questions.ts` runs cleanly today (I did not run it).

## Part 1: content flow

### The flow in one picture

```
private repo (approved JSON)  -->  Christian's machine  -->  cueory-staging  -->  check on staging  -->  cueory-prod
   status + 2 sign-offs           dry run, then apply        one-way write       locked staging site     same command, --production
```

### Who runs it, and where

Option A: a script Christian runs in Terminal (recommended).
- It is how the existing loader already works. The service-role key (an `sb_secret_` key) is typed into one Terminal
  window and forgotten when the window closes (`docs/BATCHES.md`, steps 5 to 12).
- No new secret location, no workflow, no cost.
- Weakness: it needs Christian's hands every time, and the key sits on his Mac for the length of a run.

Option B: a manually triggered GitHub Actions job.
- The key would live in GitHub secrets. The job would need the private repository's content, so it also needs a token
  that can read that repository.
- Pros: a log of who ran what, no key on his Mac.
- Cons: a new workflow (needs his approval under CLAUDE.md rule 3), a read token for the private repository stored in
  GitHub secrets, and the public repository's CI would then hold a path to real answer keys. A mistake in a workflow
  in a public repository is a bigger risk than a mistake in a Terminal window.

Recommendation: A for the launch. Revisit B only if loads become frequent. Either way the key never goes in the
repository, a commit, a comment or chat (CLAUDE.md rule 1).

### What the loader needs to learn (a later, separate pull request)

The existing loader is single-answer and four-choice. Med math has other answer types (Part 2). Two ways to extend it:

- Option 1: make the med math content fit the existing `items` model, as a `single` question with choices, and treat
  the other types as separate content. Quick for multiple choice only.
- Option 2 (recommended): add a small med math layer next to `items`: a table of med math questions whose answer is a
  structured value, with its own versions. The same status rules, the same one-published-version rule and the same
  idempotent loader pattern, copied from `20261101090000_items_and_versions.sql`. The loader gets a second mode for
  these files.

Cases (depends on pull request #1572): in that pull request a case is one object in `content/samples/math-cases.json`
(`CaseStudyData` in `src/lib/medkit/types.ts`): an order, a patient, a time and a list of steps. Each step carries its
own answer inside the step data (`answer`, `target`, `targetHalves` or `mismatch`, depending on the step kind), plus
the feedback texts. `checkStep` in `src/lib/medkit/casestudy.ts` marks the step in the browser. That is fine for a
labeled sample, but a real case loaded the same way would put every answer in the page. So for real cases the loader
must split each step in two: the part a student sees (kind, prompt, options, labels, syringe) goes to a readable
table, and the answer part goes to a closed table. Loading would use the same checks and the same two sign-offs as
questions. I have not seen how the private repository will store real cases, so this split is a proposal.

### Validation before any write

All of this runs on Christian's machine before any network call, and a failure stops the whole run (the existing
loader already does this for questions: `scripts/load_questions.ts`, "These must be fixed in the question bank first,
so nothing was written").

1. The file matches its schema. Unknown fields are refused.
2. `status` is `approved`.
3. `verified_by` is not empty and `signed_off_by` has at least two different names, compared ignoring case and spacing
   (`isReleasable` in `scripts/load-questions/bank.ts`).
4. Every question has its sources, and the answer shape fits its type (for example a numeric answer has a value, a
   unit and a tolerance).
5. The checkout is outside the public repository. The loader refuses a path inside it.
6. Nothing prints question text. Messages name a file, an id and a reason only.

### Versioning and unpublishing

- A changed question becomes a new draft version. A published version is never edited (trigger
  `item_versions_guard`, same migration as above). Publishing retires the old version in one transaction.
- Unpublishing means retiring the live version. A retired version cannot come back, and a published one cannot go back
  to draft. If a mistake is found, the fix is a corrected new version, not a reversal.
- Students who were shown the old version get a clear message when they answer it ("this question was updated; reload
  it", code `55000`, as in `check_answer`), and nothing is recorded for that answer.
- An emergency pull (a question is wrong and must disappear now): retire the version with a short service-role
  command. Today there is no loader command that only retires. That would be added with the loader change.

### Idempotent re-runs and rollback

- Re-running the same command changes nothing the second time. A run that stops partway is safe to run again
  (`docs/BATCHES.md`, "Importing a passed batch").
- Real rollback of a bad batch is "retire the versions it published". Rows are not deleted, because attempts keep a
  reference to the version they answered (`on delete restrict` in `20261101100000_attempts_and_check_answer.sql`).
- The old version stays retired and does not come back, so a rollback to the previous text means publishing it again
  as a new version. The loader must support that (it currently leaves a matching retired version retired:
  `retired-kept` in `scripts/import-batch/plan.ts`). Open point for the lead.
- Supabase's free plan has no automatic backups (CLAUDE.md, "Money"; `SECURITY.md`, "Backups, setup pending"), so the
  private repository is the real backup of the content. The database can always be rebuilt from it.

### Staging first, then production

1. Dry run offline (no database looked at).
2. Apply to `cueory-staging` with the questions left as drafts, then again with publish.
3. Christian checks them on the locked staging site.
4. Same command with `--production`, which refuses unless `CUEORY_PROD_PROJECT_REF` is set and `SUPABASE_URL` matches
   it (`guard` in `scripts/load_questions.ts`).

### Audit trail

Today the loader prints a plan and a result to the terminal, and the database keeps `created_at` on each version. There
is no record of who loaded which batch. Options:

- Option 1 (recommended): a small `content_loads` table (who, when, project, counts, the private repository's commit
  hash, never question text), written by the loader at the end of a run. Closed to all website roles.
- Option 2: Christian saves the terminal output with the commit hash in his private repository. Free, but easy to forget.

### How this public repository stays free of real content

- `/content` holds only labeled samples, schemas and approved public text (CLAUDE.md rule 7). Nothing from the private
  repository is copied here. Not in code, tests, docs, commit messages or pull request text.
- The loader refuses a checkout inside this repository, and `tests/unit/public-content-safety` and
  `tests/unit/security-public-repo` already guard the public side.
- Samples stay made-up drugs and numbers. The browser never receives a real answer from a static file once this ships:
  the static worksheet answer files (`src/pages/learn/math/worksheet-answers/[item].json.ts`) are drafts-only samples
  and must stay out of live builds.

## Part 2: answer checking

### The rule

The browser sends what the student answered. The database decides. The correct value and the rationale are returned
only after an attempt is recorded. Nothing about a question's answer is ever sent when the question is shown. This is
the same rule `check_answer` follows today.

### One function or several?

- Option 1: one function per answer type. Simple inputs, but six functions to secure and test.
- Option 2 (recommended): one function, `check_math_answer(question_id, version_id, response jsonb, settings jsonb)`.
  One place for rate limits, version checks and recording. The `response` shape depends on the question's type, and
  the function refuses any key it does not expect (the way `record_study_events` refuses unknown keys).

### Inputs and outputs by answer type

The "response" is only what the student chose or typed. Every type returns the same envelope:
`{ correct, rationale, correct_value, version_id }`, with `correct_value` and `rationale` present only after the
attempt is stored. Exact tolerances and how many steps a question has come from the question's own data in the
database, not from the browser.

| Answer type | Browser sends | Database checks | Notes |
| --- | --- | --- | --- |
| Multiple choice | the letters picked | same set as the key, all or nothing | Same logic as `check_answer`. |
| Numeric with units and rounding | a number, a unit, and the rounding modes the student chose | the number after rounding to the stated mode, against the key rounded the same way; the unit must be an allowed unit for the question | See "Rounding" below. A wrong unit is a wrong answer and the rationale says so. |
| Step builder | the ordered ids of the tiles placed | the same order as the key (or one of the allowed orders) | Tile ids are opaque ids, not the numbers. |
| Syringe measure | the marked line, as a number on the syringe's own scale | within the allowed tolerance of the key | The scale and tolerance come from the question. |
| Pump programming | the values entered (for example rate and volume) | each field against the key, with its own rounding | The response is a small object with fixed field names. |
| "Is this safe?" | safe or not safe, plus an optional reason id from a list | the decision against the key; if the reason is asked for, that as well | The list of reason ids is shown with the question; which one is right is not. |

These shapes are illustrative. The practice islands (`src/islands/ScratchBoardStep.tsx`, `ScratchBoardSyringe.tsx`,
`ScratchBoardPump.tsx`, `ScratchBoardSafe.tsx`, `ScratchBoardQuiz.tsx`) show what the browser has to send. I have not
traced every field they use, so the exact `response` shapes need a pass against those files before any migration is
written.

Cases (depends on pull request #1572): a case is a row of steps, and each step is graded on its own. Its step kinds map
onto the types above, with the browser sending only the choice (shape `StepAnswer` in `src/lib/medkit/types.ts`):

| Step kind in #1572 | Browser sends | Database checks |
| --- | --- | --- |
| `pick-supply`, `pick-syringe`, `pick-patient`, `pick-time`, `pick-choice` | one option id | equals the stored answer id |
| `draw-dose` | a number in the syringe's own unit | within half of the syringe's smallest mark of the target (the browser rule today) |
| `count-tablets` | a count of half tablets, or "hold" | equals the target, or "hold" when the tablet cannot be split |
| `pick-site` | one site id | is one of the allowed site ids |
| `check-label` | "match" or the name of the part that differs | equals the stored verdict |

So a case step can use the same function with `question_id` replaced by a case id and a step id. Whether to use one
function for both is a choice for the lead once #1572 is merged; this document does not settle it. The syringe and
pump measure types in the main table are the same idea as `draw-dose`.

### What it returns, and when

Right or wrong, the rationale and the correct value, all after the attempt is stored. An attempt is stored before
anything is revealed, exactly as `check_answer` does. A question that fails input validation is refused first, and
nothing is recorded or revealed.

### Who may call it

Option A: signed-in students only (today's `check_answer`, D-86, D-130). Simple and rate-limited per person. Does not
fit what Christian said on 2026-11-28 (guests get 10 unsaved adaptive questions, then a prompt to create an account). That is newer than D-130 and not recorded in `docs/DECISIONS.md`; the two conflict.

Option B (recommended): signed-in students for the full bank, and guests for a small fixed guest set.
- A guest has no identity to count, so a per-person limit cannot work (the reason `check_answer`'s header gives for
  being signed-in only, and the reason D-73 avoids a CAPTCHA, since it would load a third-party script).
- Instead, mark a small number of questions as "guest sample" (for example 20). A separate guest function can check
  only those. The worst case from scraping is then those 20, not the bank.
- Guest answers are not stored (no `attempts` row, no account), matching "10 unsaved". The 10 shown come from the
  adaptive engine in the browser, drawn from the guest pool.
- Guests only open after the loader marks those questions. If the pool is empty the guest path returns nothing.

Option C: guests may check anything, protected by a database-wide counter. Not recommended: one scraper can use up the
allowance for everyone, and the whole bank can still be walked slowly.

This changes D-130 (practice questions account-only), so it needs Christian's decision.

### Rate limits and anti-scraping

- Signed-in: the `check_answer` pattern, a per-person count over `attempts` under an advisory lock. 200 checks an
  hour is the number today. For med math, which has more answers per sitting, I suggest the same cap and a daily cap.
  Christian chooses.
- A new answer for a question the student already answered correctly counts as a normal attempt, so repeated calls
  cost the student their allowance.
- Guest path: a global counter and a very small pool (see above). The function can only ever reveal answers for pool
  questions.
- No function returns a list of keys, and no function accepts "all questions". The answer is returned for one question
  per call.
- Supabase's own per-project API limits still apply. I have not checked their exact numbers for the free plan, so this
  document does not rely on them.
- Whether the function can read the caller's network address (for a per-address guest limit) is not something I have
  verified in the Supabase docs, so I am not proposing it.

### Rounding

The student's rounding choices live only on their device (`cueory-math-rounding`, `src/lib/math-board/rounding.ts`).
Two ways to handle them:

- Option 1 (recommended): the browser sends the chosen mode for the answer's kind (one of `tenth`, `hundredth`,
  `whole`) in `settings`. The database checks the mode is allowed for that kind (the same table as `ROUNDING_ROWS`) and
  rounds the key the same way before comparing. The student can pick the stricter or looser mode, but cannot make a
  wrong answer right because the key is rounded by the database from its exact value.
- Option 2: the database accepts any answer inside the question's tolerance and ignores the setting. Simpler, but a
  student who chose "nearest tenth" could be told right when the course would mark them wrong.

Rounding half up (`roundTo`) must be the same in the browser and in the database, or students see a mismatch. A
shared test table of values, run in both places, is the guard. Whether the choice is stored with the attempt (so the
history reads correctly later) is a decision in the list below.

### How results reach the adaptive engine and study events

- The adaptive tables (`adaptive_objective_progress`, `adaptive_block_progress`, `adaptive_study_days`) are written by
  the student's own browser under row-level security today (`supabase/migrations/20261129120000_adaptive_progress.sql`).
  That means the browser decides the counts. For graded med math, the design note already says a graded result should
  come from the server's checked attempt (`docs/design/adaptive-account-data.md`, "How a write would work").
- Recommendation: the checking function writes the attempt, and returns a result the browser then uses to update its
  own adaptive state. Moving the adaptive counts into the function is a larger change, not needed for launch.
- `record_study_events` already records time on screen for an item and requires a published item version from the
  `items` tables (`20261102100000_study_events.sql`). Med math questions that live outside `items` would need the same
  event path, or their own. Open question for the lead.
- Guests: nothing is stored, so nothing reaches the adaptive tables. The browser keeps its own result on the device,
  as it does today.

### What never leaves the database

- The key and every rationale, until after an attempt on that question.
- Any question that is not published, and any retired version.
- The guest pool flag, tolerance values and allowed-unit lists (the question text shows units; which one is accepted
  stays in the database).
- The service-role key (GitHub secrets or Christian's machine only).

## Security review notes

Not applied. A short sketch of the shape, following `20261101100000_attempts_and_check_answer.sql`:

```sql
-- NOT APPLIED. Illustration only.
create function public.check_math_answer(question_id uuid, version_id uuid, response jsonb, settings jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- 1 refuse signed-out callers (code 28000), 2 refuse a missing or wrong-shape input (22023),
  -- 3 find the published version only (P0002), 4 refuse a stale version (55000),
  -- 5 count the caller's recent attempts under an advisory lock (54000),
  -- 6 grade, 7 record the attempt, 8 only then build the returned jsonb.
  return null;
end;
$$;

revoke execute on function public.check_math_answer(uuid, uuid, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.check_math_answer(uuid, uuid, jsonb, jsonb) to authenticated;
```

Checklist for the real migration (each item matches a pattern already in the repository):

- Row-level security on every new table, enabled in the same file that grants access (D-73). The answer table gets no
  grant to `anon` or `authenticated` and an explicit restrictive policy that refuses them, as `item_answers` has.
- Every function is `security definer` with `set search_path = ''` and schema-qualified names, `revoke execute ... from
  public, anon, authenticated`, then granted back by name. The pgTAP locked-by-default test
  (`supabase/tests/database/locked_by_default_test.sql`) fails if one is missed.
- Error codes follow the existing set: `28000` signed out, `22023` bad input, `P0002` no such question, `55000`
  stale version, `54000` too many.
- Tests to add:
  - pgTAP, modelled on `supabase/tests/database/check_answer_test.sql`: signed-out refused, bad input refused with
    nothing recorded, each answer type right and wrong, the key absent from the question's readable columns, the key
    returned only after an attempt, a stale version refused, the hourly cap, one student cannot read another's
    attempts, and `has_function_privilege` for each role.
  - `tests/unit/rpc-contract.test.ts` gets the new migration in its file list and a contract for argument names and
    order, plus the error messages the browser maps in `src/islands/rpcerrors.ts` (this file would change, and the
    rpc-contract test is a guard test that only Christian approves editing).
  - A unit test that the loader refuses an unapproved question, one with one sign-off, and a checkout inside the
    repository.
- Delete-my-account and export-my-data: attempts for med math cascade on account deletion and join the export, as
  `attempts` does.
- Privacy page and CLAUDE.md rule 2: signed-in med math attempts are study progress, which rule 2 already allows, so
  no new kind of data. The privacy page (`src/pages/privacy.astro`) would need one added sentence if med math attempts
  are listed separately, and a note that guest answers are not stored. Both pages are Christian's to approve. CLAUDE.md
  rule 2 would need no change unless guests' answers are counted anywhere (they are not in this proposal).
- Cost: $0. No new service. No new script or CDN. The free-plan limits in CLAUDE.md still apply.

Failure modes:

| What goes wrong | What happens | Defence |
| --- | --- | --- |
| The service-role key leaks | Anyone with it can read the whole key and write content | Never in the repository or chat. Rotate it in Supabase settings at once. Use the secret key (`sb_secret_`), which the loader checks for. Staging's key is separate from production's. |
| Answer scraping by repeated calls | The key for one question is revealed per attempt | Per-person caps, a small guest pool, no bulk call, and logs reviewed. Cannot be made impossible: a student who wants a key can answer wrong once. The aim is to make walking the whole bank slow and visible. |
| A stale version | A student answers a question that was just replaced | `55000` and a reload message; nothing is recorded. |
| Offline use | A check needs the network, so an offline student cannot check | Practice queues stay on the device (as `mathadaptive.ts` does) and checking waits for a connection. Decision below: whether to allow offline practice at all. `docs/OFFLINE.md` is the place to read the current offline rules; I did not read it for this proposal. |
| A bad batch is loaded | Wrong answers go live | Staging first, the loader's dry run, and retiring the versions. |
| Free project pauses after 7 days idle | Checking fails | The keep-alive decision already open in `docs/GO-LIVE.md`. |

## Preconditions (already rules)

- No real content goes public before the "Flag or comment" button works on those pages (CLAUDE.md, "Working rules").

## Decisions only Christian can make

1. Guests: do they get the 10 unsaved questions from a small fixed pool of questions that are only for guests
   (recommended), or from the whole bank? On 2026-11-28 you said guests get 10 unsaved adaptive questions; D-130
   (2026-11-02) said practice questions are for accounts only. They conflict, so please say which stands.
2. How big should that guest pool be? Suggested: about 20, so the 10 can vary.
3. How many answers may one signed-in student check per hour and per day? Suggested: the 200 an hour that exists
   today, plus a daily cap.
4. Who runs the load: you in Terminal (recommended) or a button in GitHub? The button needs a workflow and stored
   secrets, so it needs your approval too.
5. Should each load write a small record of who loaded what, and when (recommended)?
6. Do you want answers stored with the rounding choice the student used (so their history reads correctly), or just
   right or wrong?
7. May a student keep practising offline (the answers are checked later), or does practice need a connection?
8. Approve a later pull request that adds the database changes (the new tables and the checking function). That pull
   request touches database policies, so it will be labelled for you.

## Christian does by hand

Nothing is needed from you for this document to merge. If you approve it, these come later, one pull request at a
time:

1. Answer the decisions above (reply in chat with the numbers).
2. When the database pull request is ready, check that staging says its checks are green, then approve it.
3. Open the Supabase dashboard for `cueory-staging` and apply the migration by hand in the SQL Editor. Agents never
   apply migrations, and merging a pull request applies nothing.
4. In Terminal, run the loader's dry run against the private repository's checkout, following `docs/BATCHES.md` steps
   1 to 10 with the new command. You should see counts and "Nothing was written."
5. Run it against staging with `--apply`. You should see each question "done".
6. Open the locked staging site and answer a few questions. You should see right or wrong and a rationale only after
   you answer.
7. Repeat steps 4 and 5 for production with `--production` only after step 6 looks right. Close the Terminal window
   when it says "Done." so the key is forgotten.
