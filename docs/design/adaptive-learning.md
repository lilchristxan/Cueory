# Adaptive learning for Cueory

Task 4b adds an explainable practice queue and a short unit check. Review mode already schedules spaced practice, and the existing adaptive and level-test rules already choose question difficulty. Keep those rules available while the new engine is tested. Tell students why they are seeing an item, such as “due for review” or “you missed this concept recently.” The engine estimates recall of specific material and never shows an exam score or a chance of passing (D-36).

## What the device remembers

- Per card, keep its deck-scoped ID and content revision, when it was last answered, a small measure of memory strength called a half-life, and a count of successful reviews on separate days. Use only the right or wrong result. The engine needs neither the student's answer nor the question text.
- Per concept, keep correct and missed counts, the latest result and its date. Question difficulty still follows the existing rule of moving up after two correct at the current level and down after a miss. Keep item skill and concept evidence separate. Knowing one card teaches us little about the rest of a concept.
- Use compact on-device progress. An absent or invalid record starts fresh for that item. A content revision invalidates old card evidence. Local persistence is a separate change and must use the existing progress export and deletion boundary before shipping.

## How answers change predicted recall

Use [Settles and Meeder's half-life model](https://aclanthology.org/P16-1174/), where recall is estimated as two raised to the power of minus elapsed time divided by half-life. After one half-life passes, the estimate is one half. Cueory uses the equation with fixed, readable rules rather than fitting the paper's regression. A card starts with a three-day half-life. A correct answer on a later calendar day increases it by 60%. A miss halves it and resets its spaced-success count. Repeating a correct answer the same day refreshes the last answer time without increasing the strength or earning additional spaced credit. Bound the half-life between one and 120 days. These are unverified Cueory starting values.

## When a card comes back

Space reviews using the relationship between delay and retention tested by [Cepeda and colleagues](https://doi.org/10.1111/j.1467-9280.2008.02209.x). Use the first whole local-calendar interval that brings predicted recall to or below 80%, with a one-day minimum and a 14-day maximum in this pilot. A new or missed card is due tomorrow. Keep the existing 1, 3, 7 and 14 day Review ladder as the baseline for comparison (Task 4 and D-87).

After a miss, even a previously strong card comes back tomorrow. Correcting it the same day keeps tomorrow's review. After one correct recall on a later day, schedule another opportunity within three days, or sooner if the model calls for it. A second correct recall on a separate day restores the ordinary interval. This gives a student a chance to retrieve a once-familiar answer again before taking a long break. [Rawson and Dunlosky](https://pubmed.ncbi.nlm.nih.gov/21707204/) studied how relearning across sessions affects later recall. The 80% target and the one-, three- and 14-day limits are Cueory trial settings. Their effect on Cueory students is unverified.

If a future exam is set, bring long intervals forward to at most the day before it, while leaving at least one day between scheduled reviews. If no day remains between the answer and the exam, keep the ordinary due date rather than scheduling an extra exam session. After that date, normal intervals resume. Enforce the same practice-session limit near the exam and leave work visible if too many cards are due. A calendar-day input keeps time-zone changes and daylight-saving shifts out of the date rules. The design does not assume a student's exam timetable records when they are available to study.

## Which item comes next

Take first the oldest due review, then studied concepts whose smoothed success rate is below 80%, with a recent miss ahead of ties. Introduce unseen concepts before offering unused cards in concepts at or above the threshold. At the requested difficulty, prefer untried items and use the existing easier-first tie rule when a level is absent. Starting with success and failure counts for concept ranking is inspired by [Pavlik, Cen and Koedinger's Performance Factors Analysis](https://pact.cs.cmu.edu/koedinger/pubs/AIED%202009%20final%20Pavlik%20Cen%20Keodinger%20corrected.pdf). Cueory uses those counts in a transparent ordering, with no fitted coefficients. The ordering and a 20-item session cap are unverified defaults.

The browser session keeps its last accepted instant and local day if the device clock or time zone goes backward. Answers still count in that session. The rollback does not earn credit for an extra day of practice.

Pass in today's calendar day and an explicit clock reading. The caller also supplies randomness for genuine ties. Exclude the previous item before ranking, and end with a short explanation if no eligible item remains. An item can reappear after another item. Cap the number of selections, including revisits. Keep the queue local to the current session and avoid pulling in future reviews just to fill it.

## What a unit check can tell a student

Keep [the existing level-test rule](../../src/islands/leveltest.ts). Give each concept a first question at level 2, or an available neighboring level, before any follow-up. A correct first answer can open one unused level 3 question. A miss, no remaining eligible question, or a second answer finishes that concept. Stop when there is no eligible question left. Show the actual result, the difficulty tested, and open gaps such as “one question answered” or “harder question unavailable.”

For quantifying uncertainty in the small sample, use [Wilson's score interval](https://doi.org/10.1080/01621459.1927.10502953) as a descriptive range alongside the number right and number asked. Questions vary in difficulty and the second depends on the first, so the interval's nominal coverage is unverified for this design. Do not label it a measurement of the student's ability or show it as a percentage on their study screen. Surface the existing status words with an icon and a short evidence note. Keep unit-check evidence distinct from spaced mastery.

## What mastered means

In spaced practice, call a card mastered only after two correct reviews on separate days after introduction, with a current recall estimate of at least 80%. A miss resets the streak and falling recall can put a card back into review. A concept qualifies only with that evidence across at least two distinct cards, with every currently studied card for that concept meeting the threshold. If a deck has too little evidence, show that explicitly. This is Cueory's unverified operational definition, informed by the spaced retrieval model above and distinct from Learn mode's current-session meaning of “mastered.”

## Validation and release boundaries

- Unit and seeded property tests cover clock boundaries, missing items, very small decks, no immediate repeats, the session cap and the effect of a correct answer on the next interval.
- A reproducible simulation compares the engine with the existing review ladder over thousands of synthetic runs. Use simulated recall curves independent of the engine, and a separate fixed-gap recall probe. Report recall, work per calendar day, and time to the mastery rule including the share that never reaches it. See the initial synthetic results below. Simulation is a check of behavior under assumptions and says nothing about actual student outcomes.
- A hidden, non-indexed preview on the locked staging site may use the existing labeled sample deck. Keep it behind the same preview pruning rules as other draft routes. The first study-mode connection is default-off and must pass the built-answer-keys guard. The preview may use public flashcard backs. Reviewed bank items still depend on server-side checking and return only the allowed result to the engine, per D-33 and D-86.
- The engine imports no browser or network code. No database change or new dependency is needed for the standalone pilot. Account sync and using the reviewed bank stay separate from the pilot.

## Initial simulation

2,000 fixed synthetic student seeds per scheduler, each with 24 cards over 45 calendar days. The schedules share the same simulated attendance, daily cap and response draws. Their simulated memory strengthens according to a separate model that uses the time since the previous answer. The recall column is the mean probability on a shared follow-up day, seven days after the 45-day study period ends. For each card, the calculation includes all the time since that card's last practice. Workload includes first answers and reviews, averaged over every calendar day.

| Scheduler | Modeled recall at the 7-day follow-up | Answers per day | Days to first whole-deck mastery, among those who reached it | Never observed at whole-deck mastery by day 45 |
| --- | ---: | ---: | ---: | ---: |
| Adaptive | 90.11% | 5.70 | 24.13 | 27.90% |
| Existing ladder | 83.11% | 4.63 | No observations | 100.00% |

Both groups use the same Cueory mastery rule for this measurement. Requiring all cards to meet the 80% recall threshold at once favors schedules that review more frequently. The table illustrates that trade-off and cannot establish better learning or predict an exam result. These runs use no exam date; the calendar and exam rules have separate tests.

### Comparison after adding short reviews following a miss

We reran the same 2,000 seeds with the same deck, attendance, answer draws, session cap and seven-day follow-up. Only the adaptive scheduling rule changed. The earlier row is reproducible at staging commit `897f493c`.

| Adaptive schedule | Modeled recall at follow-up | Answers per calendar day | Days to first whole-deck mastery among those reaching it | Never observed at whole-deck mastery by day 45 |
| --- | ---: | ---: | ---: | ---: |
| Before | 90.11% | 5.70 | 24.13 | 27.90% |
| With short reviews following a miss | 90.13% | 5.74 | 23.83 | 2.60% |

The modeled recall difference was 0.02 percentage points with slightly more practice. The much larger change in whole-deck mastery counts how often every card met Cueory's rule on the same day.

We also matched the number of answers for each learner on each attended day. Both schedules got as many slots as the smaller eligible queue allowed, up to the same 20-answer cap. Each schedule used exactly 510,300 answers. At the seven-day follow-up, modeled recall was **89.89% before and 89.69% with short reviews**. Earlier checks can take a slot that would have gone to another card. These two simulations give different answers about the trade-off. Use delayed recall and practice effort in a student trial before rolling this out. Neither simulation measures neuroplasticity.

To reproduce either version from its checkout, use the installed dependencies:

```sh
mkdir -p work/adaptive
./node_modules/.bin/esbuild scripts/simulate-adaptive-learning.ts --bundle --platform=node --outfile=work/adaptive/simulation.cjs
node work/adaptive/simulation.cjs
# On the version with short reviews, compare the two adaptive policies at equal practice counts.
node work/adaptive/simulation.cjs --matched-work
```

## Module path and course map

The module path adds an evidence record for each learning objective and thinking skill. The existing card engine schedules retention. A learner can remember a particular card while still needing practice applying the underlying idea. The module practice exam is always open. A readiness recommendation appears when every objective has sufficient evidence at both understand and apply. [Implementation brief and phase order](https://github.com/lilchristxan/Cueory/issues/1281)

1. Begin with a lesson's video and reading. Each objective points to a teaching segment or reading section. Items carry their own objective, Bloom tier, difficulty and anchor. For example, an objective can target application while an earlier item asks the student to explain the idea. Bloom describes the thinking an item requires. A multiple-choice item can ask for a judgment, and a hard recall item can still be recall. [Krathwohl's overview of the revised taxonomy](https://doi.org/10.1207/s15430421tip4104_2)
2. Offer a short round of flashcards, label it, learning questions, dropdown blanks and matching. Then use an understand or apply diagnostic item per objective. Start at level 2 when available. Follow a correct answer with an unused level 3 item when available.
3. Send a learner with a gap back to the relevant lesson anchor before recognition, recall and application practice. Developing objectives get recall and application. Sufficient objectives get spaced review. Explain the selection, interleave objectives and cap the session at 20 items.
4. Offer an optional analyze and evaluate track after readiness. Score the action the item asks for. Analysis requires working out relationships. Evaluation requires a judgment against criteria. Design cases with the six judgment functions in mind, using original, labeled samples on the preview. [NCSBN's model and use terms](https://www.nclex.com/clinical-judgment-measurement-model.page)
5. Assemble the practice exam from fresh items according to its blueprint. Show the actual count right and reopen objectives with misses. The course map brings together understanding, application, analysis, evaluation and real-world application. Evidence for the last dimension comes from scored cases involving objectives in at least two distinct modules.

The pilot starts each objective and tier with one unit of prior weight on each outcome, Beta(1,1). Matching and card flips contribute 0.5, label it and blanks 0.75, learning questions and diagnostic items 1.0, and exam items 1.25. A cue halves the weight and a timeout is a miss. A correct higher-tier response also contributes partial evidence to lower tiers within that objective. Sufficient requires a tenth-percentile lower bound of at least 0.70, at least 3 units of observed evidence and a first-try success on a previously unseen item. A student sees a status word, icon and evidence count. The probabilities stay inside the model.

These thresholds are Cueory trial settings. Phase 8 will measure time to readiness, premature readiness and practice workload against independently simulated skills. Production Learn and browser saving stay off for this trial. Public fixtures use labeled sample content only. Later phases add the locked previews and case evidence.

The build checks sample item IDs against their existing lesson sources. For a published module, it checks item IDs and activity types against an approved, answer-free inventory. That check establishes which items the authoring process declared. The permission-checked question service remains responsible for availability and grading. The public repository contains only the labeled sample.

## Progress log

### Module learning path

- [#1283](https://github.com/lilchristxan/Cueory/pull/1283) adds the content model, sample board metadata and publication checks for objective coverage.

### Adaptive study engine

- [#1256](https://github.com/lilchristxan/Cueory/pull/1256) — design draft with the model, release boundaries and research references.
- [#1257](https://github.com/lilchristxan/Cueory/pull/1257) — shipped to staging with the pure engine, module tests and fixed-seed simulation.
- [#1258](https://github.com/lilchristxan/Cueory/pull/1258) — shipped the on-device progress format and migration to staging. Browser saving remains disconnected.
- [#1292](https://github.com/lilchristxan/Cueory/pull/1292) proposes [account-only adaptive progress](adaptive-account-data.md) for cross-device resume, export and erasure under [#1281](https://github.com/lilchristxan/Cueory/issues/1281). Database changes await approval.
- [#1266](https://github.com/lilchristxan/Cueory/pull/1266) — shipped the locked sample preview, backwards-clock recovery and measured route budget to staging.
- [Preview exam-date correction](https://github.com/lilchristxan/Cueory/pulls?q=is%3Apr+head%3Atask-adaptive%2Fpreview-exam-date) — corrects the sample form’s validation timing for Firefox.
- [#1275](https://github.com/lilchristxan/Cueory/pull/1275) — shipped the Learn connection to staging with the switch off. The existing see, choose and type flow stays active. Explicit opt-in is limited to the labeled study-skills deck in builds that allow samples.
- [Spaced relearning](https://github.com/lilchristxan/Cueory/pulls?q=is%3Apr+head%3Atask-adaptive%2Fspaced-relearning) — added short follow-up reviews after a miss and compared the two schedules on identical synthetic students.
- [Module diagnostic and remediation planner](https://github.com/lilchristxan/Cueory/pulls?q=is%3Apr+head%3Atask-adaptive%2Fdiagnostic-planner) selects diagnostic items separately for each learning objective. A missed item points back to the segment that teaches it. If the sample lacks a harder item, the planner reports the gap and preserves the fresh practice-exam items.

## Staging trial approval

Christian approved trying the 20-item session cap and the proposed spaced mastery rule on staging. The hidden preview already uses both. Study progress and the exam date stay in the open page and clear on reload.

To try the schedule, open `/preview/adaptive-learning` on locked staging. Leave the exam date blank for the ordinary schedule, or enter one as `YYYY-MM-DD`. Start the sample and answer the cards. When the session shows its next scheduled review, choose **jump to that review day** to see which card comes back. That date jump is a preview control.

## Needs Christian

- Should the exam plan include an optional lighter day before the exam? The pilot uses its usual session cap.
- Before connecting device storage, decide how saved adaptive progress should appear in download and reset, and confirm how the privacy page should describe it. The storage draft defines the format and migration only.
- If signed-in sync becomes necessary, decide what state should be shared between devices and whether the existing review rows can represent it. A new database field or policy needs a separate approved design.
- Decide whether to turn on the Learn switch for the labeled sample on locked staging. The existing Learn experience remains the default.
