# Adaptive Engine and Pre-Test Settings

Every fixed number the adaptive engine, spaced-repetition memory, practice selector, unit pre-test, study momentum rules, and level-test summary use now lives in one typed settings object: [`DEFAULT_ENGINE_SETTINGS`](../../src/islands/adaptive-learning/engine-settings.ts).

The defaults equal the previous hardcoded values, so behavior is unchanged unless you pass custom overrides.

## How Overrides Work

You can pass a partial settings object (`EngineSettingsInput`) to any engine or pre-test function. Settings resolve from most general to most specific:

1. **`DEFAULT_ENGINE_SETTINGS`** — today's built-in defaults.
2. **Top-level overrides** — change a number everywhere in that run.
3. **`byLevel.<level>`** — override any setting for one thinking level (`remember`, `understand`, `apply`, `analyze`, `evaluate`), leaving other thinking levels at their default or top-level value.
4. **`byItem.<itemId>`** — override any setting for one specific question or card id, leaving all other items untouched.

> Note: Settings marked **(unverified)** reflect reasonable starting choices rather than empirically measured student thresholds; `engine-settings.ts` lets us run counterfactuals and tune them without editing engine code.

---

## 1. Evidence and Mastery Status (`evidence`)

These settings control how [`module-path.ts`](../../src/islands/adaptive-learning/module-path.ts) turns answered questions into one of five honest words: `not started`, `gap`, `developing`, `sufficient`, or `strong`.

| Setting | Default | Plain-language meaning |
| --- | --- | --- |
| `evidence.shownAfter` | `2` | How many of the most recent direct answers at a level must all be right for the level to reach `sufficient` or `strong`. Stops a lucky streak early on from masking a brand-new miss. |
| `evidence.recentWindow` | `20` | How many recent direct answers are kept when judging status (unverified). Older misses drop off once newer work fills the window. |
| `evidence.transferWindow` | `6` | How many transferred-credit records from higher thinking levels are kept at a lower level (unverified). Kept separate from direct answers so transfer credit cannot push direct evidence out. |
| `evidence.sufficientLowerBound` | `0.7` | Minimum conservative probability estimate (at `lowerBoundPercentile`) needed for a level to count as `sufficient`. |
| `evidence.lowerBoundPercentile` | `0.1` | Which percentile of the Bayesian belief is checked (`0.1` means the 10th percentile—90% sure the student is at least this reliable). |
| `evidence.sufficientEvidence` | `3` | Minimum total weighted direct evidence required before a level can become `sufficient` (so one or two lucky items cannot certify a level). |
| `evidence.strongLowerBound` | `0.8` | Conservative lower bound needed to promote a `sufficient` level to `strong` (unverified). |
| `evidence.gapBelowMean` | `0.5` | Average belief below which a not-yet-sufficient level is labeled `gap` instead of `developing` (unverified). |
| `evidence.priorAlpha` | `1` | Starting pseudo-right count before any answer (`Beta(1, 1)` uniform prior). Higher values pull early estimates toward success; both priors equal keeps the start neutral. |
| `evidence.priorBeta` | `1` | Starting pseudo-miss count before any answer (`Beta(1, 1)` uniform prior). |
| `evidence.transferShare` | `0.5` | Fraction of a right answer's weight passed down as credit to every lower thinking level on the same concept. Misses never transfer downward. |
| `evidence.weightTolerance` | `1e-9` | Tiny floating-point tolerance when comparing weighted sums and Beta bounds (so `0.5 + 0.5 + 2.0` still equals `3`). |

## 2. Question and Source Weights (`weights`)

Controls how much evidence a single answer adds before guessing or slip adjustments.

| Setting | Default | Plain-language meaning |
| --- | --- | --- |
| `weights.byTechnique.flashcards` | `0.5` | Points added by one flashcard answer (unverified). |
| `weights.byTechnique['label it']` | `0.75` | Points added by one label-it question (unverified). |
| `weights.byTechnique['fill in the blank']` | `0.75` | Points added by one fill-in-the-blank question (unverified). |
| `weights.byTechnique.matching` | `0.5` | Points added by one matching question (unverified). |
| `weights.byTechnique['learning questions']` | `1` | Points added by one standard learning question (unverified). |
| `weights.byTechnique['case questions']` | `1.25` | Points added by one multi-step case question (unverified; matches practice exam weight). |
| `weights.bySource.diagnostic` | `1` | Weight used when an item comes from a diagnostic quiz or unit pre-test, overriding technique weight (brief default `1.0`). |
| `weights.bySource['practice exam']` | `1.25` | Weight used when an item comes from a module practice exam (brief default `1.25`). |
| `weights.defaultWeight` | `1` | Fallback weight when an answer omits both source and technique (unverified). |
| `weights.cueShare` | `0.5` | Fraction of credit kept when the student answered right after taking a hint/cue (misses still count in full). |

## 3. Recognition Guessing Allowance (`guess`)

Scales down right answers on recognition formats (`matching` and `learning questions`) when fewer answer choices make lucky guessing easier: `(1 - 1/options) / (1 - 1/referenceOptions)`, capped at `maxMultiplier`.

| Setting | Default | Plain-language meaning |
| --- | --- | --- |
| `guess.defaultOptions` | `4` | Option count assumed on a recognition question when the item does not report its option count (unverified). |
| `guess.referenceOptions` | `4` | Reference option count whose guess scaling equals `1` (4-option multiple choice gets full credit). |
| `guess.minOptions` | `2` | Lowest option count allowed in the guessing formula (prevents division by zero or negative weights). |
| `guess.maxMultiplier` | `1` | Upper cap on the guess multiplier so having 5+ options does not inflate weight above `1`. |

## 4. Slips (`slips`)

Protects students who miss once after a strong run from losing all momentum immediately.

| Setting | Default | Plain-language meaning |
| --- | --- | --- |
| `slips.runLength` | `4` | Consecutive direct right answers required right before a miss for that miss to count as a slip instead of a normal miss (unverified). |
| `slips.missShare` | `0.5` | How much of a normal miss penalty a slip adds to the belief (`0.5` = half a miss) (unverified). |

## 5. Spaced Memory and Card Mastery (`memory`)

Used by [`memory.ts`](../../src/islands/adaptive-learning/memory.ts) and card retention inside [`module-path.ts`](../../src/islands/adaptive-learning/module-path.ts).

| Setting | Default | Plain-language meaning |
| --- | --- | --- |
| `memory.recallTarget` | `0.8` | Predicted probability of recall (`80%`) used to decide when a card needs review and when a card qualifies as mastered. |
| `memory.initialHalfLifeDays` | `3` | Starting memory half-life in days on a card's very first answer (at 3 days, 80% recall hits ~1 day later). |
| `memory.minHalfLifeDays` | `1` | Shortest half-life in days a card can shrink to after misses. |
| `memory.maxHalfLifeDays` | `120` | Longest half-life in days a card can grow to after repeated spaced reviews. |
| `memory.spacedGrowthFactor` | `1.6` | Multiplier on a card's half-life when answered right on a later calendar day than its previous review. |
| `memory.missHalfLifeFactor` | `0.5` | Multiplier applied to a card's half-life after a miss (`0.5` halves the half-life). |
| `memory.masterySpacedSuccesses` | `2` | Distinct-day successes required before a card can count as mastered. |
| `memory.conceptMasteredMinCards` | `2` | Distinct mastered cards required for an entire concept to count as mastered (so one card can never master a concept alone). |

## 6. Review Scheduler (`scheduler`)

Used by [`scheduler.ts`](../../src/islands/adaptive-learning/scheduler.ts) to choose the calendar day a card next comes due.

| Setting | Default | Plain-language meaning |
| --- | --- | --- |
| `scheduler.minIntervalDays` | `1` | Minimum gap in days before a reviewed card is scheduled again. |
| `scheduler.firstRecoveryCapDays` | `3` | Maximum interval in days right after a card's first spaced success (keeps recovery cautious after intro or a lapse). |
| `scheduler.maxIntervalDays` | `14` | Maximum interval in days between scheduled reviews once recovered (2+ spaced successes). |
| `scheduler.examLeadDays` | `1` | If an upcoming exam date is known, pull longer intervals forward so review happens at least this many days before the exam. |

## 7. Fading and Overdue Reviews (`fading`)

Used by [`module-path.ts`](../../src/islands/adaptive-learning/module-path.ts) when a level's cards cross their scheduled review dates without practice.

| Setting | Default | Plain-language meaning |
| --- | --- | --- |
| `fading.fadeShare` | `1` | Share of a level's cards that must be overdue before the level's status drops (`1` = all cards overdue; matches the `fadeShare = 1` simulation choice, unverified). |
| `fading.overdueGraceDays` | `0` | Extra days past the scheduler's `reviewDue` date before a card counts as overdue (unverified; `0` means the day after `reviewDue`). |
| `fading.dropStatuses` | `1` | Number of status levels lowered when a level fades (`1` drops `strong` to `sufficient`, or `sufficient` to `developing`, never below `gap`). |

## 8. Adaptive Sequencing (`sequencing`)

Controls variety and interleaving in `nextStep()` inside [`module-path.ts`](../../src/islands/adaptive-learning/module-path.ts).

| Setting | Default | Plain-language meaning |
| --- | --- | --- |
| `sequencing.sameConceptRun` | `2` | Maximum consecutive items from the same concept before interleaving asks a different concept that needs work. Set to `0` to disable concept run limiting. |
| `sequencing.sameTechniqueRun` | `2` | Maximum consecutive steps using the same technique when another fitting technique is available for the level. Set to `0` to disable technique switching. |

## 9. Practice Item Selector (`selector`)

Used by [`selector.ts`](../../src/islands/adaptive-learning/selector.ts) when picking from due/weak/new items.

| Setting | Default | Plain-language meaning |
| --- | --- | --- |
| `selector.sessionLimit` | `20` | Maximum practice selections allowed in a single session before pausing. |
| `selector.weakPriorRight` | `1` | Smoothing pseudo-right count added when estimating whether a concept is weak (`(right + weakPriorRight) / (right + wrong + weakPriorRight + weakPriorWrong)`). |
| `selector.weakPriorWrong` | `1` | Smoothing pseudo-wrong count added when estimating whether a concept is weak. |
| `selector.defaultPreferredLevel` | `2` | Default difficulty tier (`1`, `2`, or `3`) used to rank candidate cards when a concept has no explicit preferred level. |

## 10. Unit Pre-Test (`pretest`)

Controls unit pre-test eligibility, length, verdict strictness, and event logging in [`level-pretest.ts`](../../src/islands/adaptive-learning/level-pretest.ts).

| Setting | Default | Plain-language meaning |
| --- | --- | --- |
| `pretest.itemsPerLevel` | `2` | Questions asked per topic at each pre-test thinking level (`understand` and `apply` -> 4 questions per topic by default). |
| `pretest.minTopics` | `2` | Minimum number of testable topics a unit must have before offering a pre-test. |
| `pretest.maxTopics` | `6` | Maximum number of topics included in one pre-test sitting (caps sitting length at `6 * 4 = 24` questions; skipped topics rotate first next time). |
| `pretest.maxMisses` | `0` | Maximum missed questions allowed on a tested topic while still calling it `solid` (`0` requires zero misses; can also be overridden per level via `byLevel`). |
| `pretest.minOptions` | `2` | Minimum option count clamped when saving pre-test answer events. |
| `pretest.maxOptions` | `8` | Maximum option count clamped when saving pre-test answer events. |

## 11. Study Momentum and Streaks (`momentum`)

Controls set sizes, break nudges, forgiving streaks, and daily goals in [`momentum.ts`](../../src/islands/adaptive-learning/momentum.ts).

| Setting | Default | Plain-language meaning |
| --- | --- | --- |
| `momentum.setSize` | `5` | Target number of items in a single short study set. |
| `momentum.setsBeforeBreak` | `4` | Completed sets in one sitting before suggesting a good place to stop (also caps `dailyGoalSets`). |
| `momentum.minSetsForTiredness` | `3` | Number of consecutive sets examined for a declining-accuracy fatigue trend (`a -> b -> c`). |
| `momentum.tiredDrop` | `0.2` | Overall accuracy drop (`20 percentage points`, split evenly across consecutive steps) across that window that triggers a tiredness break suggestion. |
| `momentum.restDaysPerWeek` | `2` | Missed days forgiven inside each rolling streak window without breaking the streak. |
| `momentum.streakWindowDays` | `7` | Rolling window length in days over which rest days are counted. |
| `momentum.maxStreakScanDays` | `3650` | Maximum lookback in days (~10 years) when counting a streak. |
| `momentum.daysPerGoalStep` | `7` | Streak days required to increase the daily goal by one set. |
| `momentum.minDailyGoalSets` | `1` | Starting daily goal in sets on a student's first day. |

## 12. Level-Test Estimate (`levelTest`)

Used by [`level-test.ts`](../../src/islands/adaptive-learning/level-test.ts).

| Setting | Default | Plain-language meaning |
| --- | --- | --- |
| `levelTest.confidenceZ` | `1.96` | Normal z-score used to compute the descriptive Wilson interval (`1.96` corresponds to 95%). |

## 13. Lesson-Level Unit Pre-Test (`lessonPretest`)

Used by [`pretest.ts`](../../src/islands/adaptive-learning/pretest.ts) for lesson-level unit pre-tests.

| Setting | Default | Plain-language meaning |
| --- | --- | --- |
| `lessonPretest.perLesson` | `2` | Questions drawn per lesson in a lesson-level unit pre-test. |
| `lessonPretest.maxQuestions` | `20` | Maximum total questions drawn in a single lesson-level pre-test sitting (matches `MAX_PRETEST_ASKED` in `adaptivestore.ts`). |
| `lessonPretest.minAskedForMastery` | `2` | Minimum asked questions required for a lesson with all-right answers to qualify as `mastered`. |
