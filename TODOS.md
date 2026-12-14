# TODOS

## Admin portal

### Remove the old generator's backend

**What:** Delete `admin/ai:generateAIQuestions` and `core/questions:saveAIQuestion`, and their tests.

**Why:** The v0.11.0.0 generator replaced the page that called them. `saveAIQuestion` saves a question as public with no review and no quality check, so nothing should keep calling it.

**Context:** Nothing in `src/` calls either. A tab open on the old generator page from before v0.11.0.0 still could, until it is reloaded.

**Effort:** S
**Priority:** P3
**Depends on:** Old tabs gone (a week after v0.11.0.0 ships)

### Give Claude's quality check the owner's reject reasons

**What:** Pass recent review decisions (`questionReviews` with outcome `approve`/`reject` and their `reasons`) to `qualityCheckContext` in `convex/lib/qualityCheck.ts`.

**Why:** The check already accepts the owner's keep/reject decisions with reasons as calibration, and the app passes none. Since v0.11.0.0 the review queue stores reject reasons in the check's own codes.

**Context:** An earlier experiment with the owner's decisions as context lowered rejects but missed the bar, so measure before publishing on it.

**Effort:** M
**Priority:** P2
**Depends on:** Enough reviewed questions with reasons

### Rework the Duplicates page

**What:** Bring the Duplicates page in line with the review queue: a list with a preview, bulk decisions and keyboard keys.

**Why:** The owner can't use it while the review backlog is large.

**Context:** Deferred by the owner during the v0.11.0.0 admin rebuild.

**Effort:** M
**Priority:** P3
**Depends on:** Review backlog cleared

### Roll engagement up by day for Reports

**What:** Add a daily per-question rollup of analytics events and have `admin/reports:getPerformanceReport` read it.

**Why:** The report reads at most 3,000 questions and the latest 10,000 events at once, and says so when it hits either limit.

**Context:** `convex/admin/reports.ts` (`REPORT_QUESTION_LIMIT`, `REPORT_EVENT_LIMIT`). Fine while there are few users.

**Effort:** M
**Priority:** P3
**Depends on:** Real usage

## Teams removal

### Remove what keeps old apps working

**What:** Remove `convex/lib/ignoredWorkspaceArg.ts` and the `organizationId` argument it adds, the `core/organizations:getOrganizations` stub and `core/billing:getEffectiveEntitlements`, and the tests in `convex/workspace_removed.test.ts` that cover them.

**Why:** Apps loaded before v0.8.0.0 still send a workspace and ask for these; v0.8.1.0 narrowed the schema but kept them, since that release reached users the same day.

**Context:** The app updates itself when a page loads, but a tab left open keeps the old code until it is reloaded. Removing them makes such a tab's feed, settings and account menu fail.

**Effort:** S
**Priority:** P3
**Depends on:** Old tabs gone (a week or two after 2026-11-11)

### Stop a stale tab's saves from replacing a person's own lists

**What:** Make `updateLikedQuestions`, `updateHiddenQuestions`, `updateHiddenStyles` and `updateHiddenTones` do nothing (or only add) when the call still carries an `organizationId`.

**Why:** These replace the whole list. A tab opened before v0.8.0.0 with a workspace selected holds that workspace's list, so a save from it can demote a person's own likes and drop their hidden styles and tones.

**Context:** `convex/core/userSettings.ts`; the old argument is accepted by `ignoredWorkspaceArg`. Goes away with it (see above). The `merge*` mutations are safe (they only add). The window lasts until the tab's settings query refreshes. Deferred by the owner at the v0.8.0.0 ship review.

**Effort:** S
**Priority:** P2
**Depends on:** None

### Stop the style backfill rescheduling itself without progress

**What:** Have `updateQuestionsWithMissingStyleIds` reschedule only when it patched something (or move a cursor past questions it can't resolve), as the tone backfill reports unresolved slugs.

**Why:** With 100 questions missing a style id whose slug matches no shared style, each run patches nothing and schedules itself again at once. v0.8.0.0 widened this to slugs that only a team's style had.

**Context:** `convex/internal/styles.ts`, run by a daily cron; compare `updateQuestionsWithMissingToneIds` in `convex/internal/tones.ts`. Deferred by the owner at the v0.8.0.0 ship review.

**Effort:** S
**Priority:** P3
**Depends on:** None

### Skip an embedding for a style, tone or topic that was deleted

**What:** Make `addStyleEmbedding`, `addToneEmbedding` and `addTopicEmbedding` skip a row that no longer exists.

**Why:** An embedding request already waiting on the provider can insert an orphan after its row was deleted.

**Context:** The embedding mutations in `convex/internal/styles.ts`, `tones.ts` and `topics.ts`. Found at the v0.8.0.0 ship review.

**Effort:** S
**Priority:** P3
**Depends on:** None

## AI usage

### Close a remaining AI usage accounting gap

**What:** One AI path can skip usage accounting in some conditions. The specifics are in the owner's private plan doc ("v0.1.0.0 security follow-ups").

**Why:** AI spend can exceed plan limits.

**Context:** Fix alongside the rate limiter / spend cap work.

**Effort:** M
**Priority:** P1
**Depends on:** Rate limiter / AI spend cap

### Alert on an AI pause and decide how to protect the shared budget

**What:** Email the owner (the existing `internal.email.sendEmail` notifier, `CRONS_NOTICE_EMAIL`) the first time user AI pauses each day, with the day's spend. Then decide how the shared user budget should be split. The specifics are in the owner's private plan doc ("v0.1.0.0 security follow-ups").

**Why:** The user budget is shared, so it can run out early for everyone, and today nobody hears about it. Since v0.5.0.0 a call costs about four times as much against the same default budget, and calls in flight count at their upper estimate, so the pause comes sooner.

**Context:** `convex/lib/aiSpend.ts` (caps), `convex/lib/aiSpendGuard.ts` (where a pause is detected). `generationRuns.requestedByUserId` and `costUsd` give per-user spend, except for calls that kept their reservation without an answer (`keepAiReservation`): their cost is on the daily ledger only, and since v0.5.1.0 each signed-in person has five slots a day for calls that are running, unanswered or cut off (`DAY_LIMITS.aiUnanswered` in `convex/lib/aiRateLimit.ts`). Deferred by the owner during the v0.2.0.0 review.

**Effort:** M
**Priority:** P2
**Depends on:** None

### Decide how AI answers cut off by the length limit are charged

**What:** Settle one rule for whether a person keeps their AI use when an answer is cut off by our output cap, for the feed, the daily email, previews and remix alike. The specifics are in the owner's private plan doc ("Security follow-ups (private)").

**Why:** Today every cut-off gives the use back. That made sense when the cap was too small for the model, but since v0.3.2.0 the cap leaves room for the model's thinking.

**Context:** `wasPaidInFull` and `retryUnusableOutput` in `convex/lib/generationRunner.ts`; the refunds happen in the callers (`convex/internal/ai.ts`, `convex/core/questions.ts`) through `wasAiCallBilled`. Since v0.5.1.0 a cut-off answer also keeps one of the person's five unanswered-call slots (`createChatCompletionWithRetry`); if the refund rule changes, decide whether it still should. Deferred by the owner during the v0.3.2.0 review (decision 3aab4fc9).

**Effort:** S
**Priority:** P2
**Depends on:** None

### Don't charge a provider error that arrives as a success

**What:** Treat an OpenRouter response that has HTTP 200 but a top-level `error`, or no `choices`, as a failed call: release its reservation and take the existing retry-or-throw path. Keep the whole-reservation charge for a completion that has choices but no reported cost.

**Why:** Such a response is settled as a paid completion at everything set aside for it (about 5 to 10 cents since v0.5.0.0, 2 cents before), and the unusable-output retry does it a second time. During a provider outage a handful of them can pause user AI for the day. It isn't certain these calls are free, so check what OpenRouter bills for an error raised after the model started before releasing the money.

**Context:** `createChatCompletionWithRetry` and `retryUnusableOutput` in `convex/lib/generationRunner.ts`, `settleAiCompletion` in `convex/lib/aiSpendGuard.ts`. Since v0.4.10.0 a reply that isn't a completion object at all keeps its reservation and isn't sent again; this is the reply that is an object with an `error` and no choices. Deferred by the owner during the v0.5.0.0 review.

**Effort:** S
**Priority:** P3
**Depends on:** None

### Size the AI provider timeout from the output cap

**What:** Give each OpenRouter call a timeout based on its `max_tokens`.

**Why:** The client times out at a flat 30 seconds. A 10-question batch takes about 20 seconds today, so a slower model would time out. A timed-out call isn't sent again and keeps its spend reservation, so a timeout that is too short fails requests and uses up the daily budget on answers nobody receives.

**Context:** `openRouterClient` and `createChatCompletionWithRetry` in `convex/lib/generationRunner.ts`. The SDK's own retries are off (`maxRetries: 0`), so the app's loop is the only retry: it reserves per attempt and retries 408, 429 and 5xx responses and dropped connections. Deferred during the v0.3.2.0 review (decision da9ce3c3).

**Effort:** S
**Priority:** P3
**Depends on:** None

### Stop the daily-email batch at a call that keeps its reservation

**What:** Have the daily-email batch stop generating once a call times out or its response can't be parsed, the way the nightly pool does, then send the emails already prepared. Apply the same rule to a delivery's later attempts.

**Why:** The batch generates for many readers in one job. On a slow-provider morning each reader's call waits out the 30-second timeout and is charged to the system budget, and the prepared emails wait behind them.

**Context:** `processNewsletterBatch` in `convex/internal/newsletterBatch.ts`, the generation call in `convex/internal/newsletter.ts`, `MAX_DELIVERY_ATTEMPTS` in `convex/internal/newsletterDelivery.ts`. `keptAiReservation` (`convex/lib/aiSpendGuard.ts`) marks the error object, which doesn't survive `ctx.runAction`, so the signal has to be returned or carried in `ConvexError` data. Deferred during the v0.4.10.0 review.

**Effort:** M
**Priority:** P2
**Depends on:** None

### Say why a pool run stopped early

**What:** Show the reason a nightly pool run stopped on the admin pool page.

**Why:** The pool page shows only how many errors there were.

**Context:** `generateNightlyQuestionPool` in `convex/internal/ai.ts` and `src/app/admin/pool/page.tsx`. Deferred during the v0.4.10.0 review.

**Effort:** S
**Priority:** P2
**Depends on:** None

### Let the feed recover after an AI refusal, and pause after a call that gets no answer

**What:** On the feed, a rate-limit refusal switches AI questions off until the page is reloaded. Clear that when the filter changes (a paused budget stays final). And stop the feed's own generation for the page session after a call that timed out or was cut off, instead of asking again on the next page.

**Why:** Since v0.5.1.0 a person has five slots a day for AI calls that are still running or got no answer. Changing filters quickly can hold all five for a few seconds, and the refusal that follows turns AI off for the session. On a slow-provider day the feed can use up the five by itself, and remix is then refused until the next day.

**Context:** `aiPausedRef` in `src/pages/InfiniteScrollPage.tsx`. The refusal is `AI_RATE_LIMITED` with `ERROR_MESSAGES.AI_UNANSWERED_LIMITED`. A call that got no answer reaches the feed as a plain error with no code (the marks in `convex/lib/aiSpendGuard.ts` and `convex/lib/generationRunner.ts` don't cross `ctx.runAction`), so it needs one the client can read. Deferred by the owner during the v0.5.1.0 review.

**Effort:** S
**Priority:** P2
**Depends on:** None

### Let a held AI slot lapse when its request dies

**What:** Give a running call's unanswered-call slot an expiry a little past the provider timeout, so a request the platform stops mid-call doesn't hold its slot until midnight.

**Why:** A slot is given back by the request that held it. If that request is stopped first (a long action at the time limit, a crash), the slot stays held for the rest of the day, the same way its spend reservation stays on the ledger. `internal/aiRateLimit:resetAiUnanswered` gives one person theirs back by hand.

**Context:** `holdAiUnanswered` and `releaseAiUnanswered` in `convex/lib/aiRateLimit.ts`, held in `createChatCompletionWithRetry` (`convex/lib/generationRunner.ts`). Running and kept slots share one count per day, so an expiry needs them told apart. Deferred by the owner during the v0.5.1.0 review.

**Effort:** M
**Priority:** P3
**Depends on:** None

### Stop a batch when the provider asks for a long wait

**What:** Treat a call that gave up because the provider's `Retry-After` was over 20 seconds as a reason to stop a pool run.

**Why:** The batch moves straight on and sends again to a provider that asked for a pause. Nothing is charged.

**Context:** `getOpenRouterRetryDelayMs` and `MAX_RETRY_DELAY_MS` in `convex/lib/generationRunner.ts`, `isAiStopError` in `convex/lib/aiRateLimit.ts`. Deferred during the v0.4.10.0 review.

**Effort:** S
**Priority:** P3
**Depends on:** None

## Generation

### Refit or drop the Jev quality questions, now that the Phase 0 labels are in

**What:** The owner's labels are done (Oct 2026) and the comparison is in `evals/README.md`: the Jev gate's pass verdict matched the owner on 69% of generated questions, below the 75% that passing everything would match, and only readability separated keeps from rejects. Decide whether to refit the quality cutoffs in `evals/jev.mjs` on the labels or drop the quality questions and keep Jev for duplicates. Either way the pass and review rates change, so rescore every committed run and rebuild both baselines afterwards: `compare.mjs` refuses runs scored under different cutoffs.

**Why:** The Jev quality cutoffs are still provisional, so the pass and review rates in the `v0-5-2` baseline (three runs on Opus 5.5, pooled in v0.5.3.0) are a rough guide only. Refitting changes `CUTOFFS_HASH`, so rescore the runs (`node evals/score.mjs <run> --force`, then `evals/baseline.mjs --force`) afterwards. `single_ask` is the cutoff to look at first: it is the top reason an Opus question misses the gate (40 of 300).

**Context:** Deferred from plan: Phase 0 spec (the plan doc's "Phase 0 spec" tab). The labeling page and Claude's blind labels are in the owner's private Question Labels artifact; labels are not stored in this repo.

**Effort:** M
**Priority:** P1
**Depends on:** The owner's labels

### Handle answers cut off by the length limit better

**What:** Three changes:
- Retry a cut-off once. The model's thinking varies from call to call, so a second try usually fits.
- Show people the readable "couldn't use the answer" message instead of a bare server error.
- Record on the run that it was cut off: `finish_reason`, `max_tokens` and the reasoning-token count.

**Why:**
- The daily email makes one generation attempt per reader, so a single overrun means no email that day.
- Cut-offs currently read as "Unterminated string in JSON", so nobody can tell how close calls get to the cap.

**Context:** `retryUnusableOutput`, `UnusableOutputError` and `parseCandidates` in `convex/lib/generationRunner.ts`; `settleAiCompletion` in `convex/lib/aiSpendGuard.ts` stores the usage. Deferred during the v0.3.2.0 review (decision ede332ff).

**Effort:** M
**Priority:** P2
**Depends on:** Decide how AI answers cut off by the length limit are charged

### Measure a reasoning limit with the eval before setting one

**What:** Run the Phase 0 eval seeds with and without OpenRouter's `reasoning` limit (for example low effort, or a token budget) and compare question quality, latency and cost.

**Why:** v0.3.2.0 leaves room for the model's thinking but doesn't limit it. Every feed fill and remix spends about 500 to 1,600 thinking tokens first, which costs a few seconds and some money. Capping it blind could make questions worse.

**Context:** The eval harness is in `evals/`. Since v0.5.0.0 the default model is Opus 5.5 (`GENERATION_MODEL` in `convex/lib/generationRunner.ts`). It spends a few hundred hidden tokens before a short answer (measured on the quality check, Oct 2026), so this still applies; the thinking-token figures above were measured on Gemini 3.8 Flash.

**Effort:** S
**Priority:** P2
**Depends on:** Phase 0 eval harness merged

### Finish the checks on the admin pool trigger's numbers

**What:** Give the pool trigger's combination count an upper limit, make the same check inside the internal pool action, decide whether the per-combination question count should be refused or held to its range, and show a refusal as a readable message on the pool page.

**Why:** v0.5.2.0 checks only that the combination count is a whole number of one or more. Only an admin can start a pool run, and the admin page doesn't send this number.

**Context:** `triggerPoolGeneration` in `convex/admin/questions.ts`, `generateNightlyQuestionPool` in `convex/internal/ai.ts` and `handleGenerate` in `src/app/admin/pool/page.tsx`. Pick the upper limit so a run fits inside one action. Deferred during the v0.5.2.0 review (decision ac90015f).

**Effort:** S
**Priority:** P3
**Depends on:** None

### Tighten how the eval harness handles model names and failed calls

**What:** Five small gaps left from the v0.4.9.0 and v0.5.0.0 reviews of `--model`:
1. Classify a failed `npx convex run` from its whole output, not its last three lines, so a refusal isn't misfiled when the CLI prints something after it.
2. Treat `--model` naming the app's default model as the default, so a run can be pointed back at it.
3. Decide whether to refuse router names like `openrouter/auto` and variants like `:online`, which change more than the model.
4. Keep the commit each committed run cites reachable after a squash merge (tag it, or keep the branch).
5. Record the model a default-model run actually used. Such a run records no model, so a rerun after the default changes regenerates its failed seeds on the new model, and `compare.mjs` only reports the mix afterwards.

**Why:** Each can make a run's record say something slightly different from what ran, or tie a run name to a model that never generated.

**Context:** `cliError` and `classifyFailure` in `evals/runRecord.mjs`, the resume rules in `evals/generate.mjs`, `OPENROUTER_MODEL` in `convex/lib/generationRunner.ts`, and `generator.commits` in each `evals/runs/*/summary.json`. Deferred during the v0.4.9.0 review.

**Effort:** S
**Priority:** P3
**Depends on:** None

### Guard the hand-run eval scripts against a wrong file or a wrong run

**What:** Three gaps left from the review of the pairs and pick-the-best scripts:
1. Tie a labels or choices file to its set. `select.mjs score` and `pairs.mjs score` match by card or pair id alone, every pair set starts at `p001`, and a drawn set starts at `q001` unless `--start` is given, so a file from another set is scored without a warning.
2. Decide a comparison without the fit questions when a run was given its own prompt. Such a run records `promptLabel: "given"` and the app's definitions, which that prompt may never have shown the model, and `compare.mjs` only reports the label as a change.
3. Record the model that answered each check. With `--model`, a judged file records the model asked for, and a preset or router name can resolve to different models between calls.

**Why:** Each can print a number that looks right and isn't, with no error. All three take a script run by hand on the wrong input.

**Context:** (1) `scoreSet` in `evals/selectRecord.mjs`, `scorePairs` in `evals/pairsRecord.mjs` and the `--start` default in `evals/select.mjs`; the first blind set was matched by question text. (2) `generateEvalBatch` in `convex/internal/evals.ts` returns the built prompt's definitions also when a prompt was given; see `taxonomyHashOf` in `evals/stats.mjs` and the without-fit rule in `evals/compare.mjs`. The two runs the eval's own brief wrote (`pairs1-brief`, `cells-brief`) are refused by `score.mjs` and `judge.mjs`. (3) `evalQualityCheck` in `convex/internal/qualityCheck.ts` returns its `model` argument, and `judge()` already has the resolved one. Deferred by the owner during the pre-landing review, 2026-10-12.

**Effort:** S
**Priority:** P3
**Depends on:** None

### Tighten the blind-set scripts after the adversarial review

**What:** Six points left from the last review of the eval scripts:
1. Apply the `--context` label check in `judge.mjs` only when there is something to send, so a finished name can still be re-read after the decisions file has changed. A name judged with `--context` before the own-decision rule can't be reprinted today.
2. Record a version of the judge's added context instructions in a judged file and compare it on a rerun, as `promptVersion` is.
3. Weigh each control by the size of the rest of its batch in the no-picking rate, which leans low when batches differ.
4. Count the seeds `buildPairs` leaves out because one run has no usable question for them, and refuse two runs from different seeds files.
5. Decide whether the number of cards a cell gets (one for a batch with no pick, four for a full one) tells the labeler too much.
6. Have the two `score` commands refuse a labels or choices file inside the repo that git doesn't ignore.

**Why:** (1) and (2) can put verdicts made under different instructions into one file with no error, or lock a finished file. (3) and (4) shift a printed number a little. (5) and (6) protect the blind and keep the owner's labels out of the repo.

**Context:** (1) the checks near the top of `evals/judge.mjs`. (2) `CONTEXT_INSTRUCTIONS` in `convex/lib/qualityCheck.ts` and what `evalQualityCheck` returns. (3) `wholeBatch` in `evals/selectRecord.mjs`; the key doesn't store each batch's size. (4) `buildPairs` in `evals/pairsRecord.mjs`. (5) `drawSet` in `evals/selectRecord.mjs`: every seed in `seeds-new-cells.json` is a distinct style, tone and topic, all shown on the card. (6) `evals/select.mjs` and `evals/pairs.mjs`. Three more points went away with the eval's own brief, when the app took it over. Deferred by the owner during the adversarial review, 2026-10-12.

**Effort:** S
**Priority:** P3
**Depends on:** None

### Tidy the eval scripts' shared code

**What:** Four tidy-ups from the same review, none of which changes what a script does:
1. Drop the `length` parameter of `wordRuns` and `isNearCopy`, which nothing sets.
2. Move the JSON reader, the name check and the run loader that `pairs.mjs`, `select.mjs` and `judge.mjs` each define into `evals/runRecord.mjs`.
3. Have `buildPairs` read run files with `savedQuestions`.
4. Read flags with `parseArgs` from `node:util` in the four scripts.

Smaller still: have `select.mjs` say "4 or above" from its constant where it writes "or 5" beside it, and test bad arguments in the pure modules so fewer tests start a process.

**Why:** The scripts repeat a little code and read flags four ways, so a change to one is easy to miss in the others. The script tests add a few seconds to every test run.

**Context:** `evals/pairsRecord.mjs`, `evals/judgeRecord.mjs` (`savedQuestions`), `evals/runRecord.mjs`, and the flag handling at the top of `evals/generate.mjs`, `judge.mjs`, `pairs.mjs` and `select.mjs`. The tests match each script's usage text on stderr. `savedQuestions` keeps a text repeated inside one run only the first time, where `buildPairs` can show it under two seeds: cover that with a test before switching. Deferred by the owner during the pre-landing review, 2026-10-12.

**Effort:** S
**Priority:** P4
**Depends on:** None

### Check remix output before showing it

**What:** Reject a remix whose `finish_reason` isn't "stop", not just "length". Run the generation text checks on it too: length, one question mark, a single line.

**Why:** A "content_filter" or "error" ending with partial text still comes back as a successful remix. Since v0.3.2.0 the cap no longer limits how long the visible text can be. Since v0.4.2.0, saving a remix applies the 500-character limit on question text (`MAX_QUESTION_TEXT_LENGTH`), so a remix over 500 characters is refused when the drawer saves it, after the AI request was counted. Checking the length in `remixQuestionForUser` before it returns would catch it earlier.

**Context:** `runRemixQuestion` in `convex/lib/generationRunner.ts`; `validateGeneratedQuestion` in `convex/lib/promptArchitecture.ts`; `requireQuestionText` in `convex/lib/questionText.ts`. New questions people write are capped at 500 characters, but older and admin-written questions of up to 1,000 characters can still be remixed, so a length limit needs care. Deferred during the v0.4.2.0 review.

**Effort:** S
**Priority:** P3
**Depends on:** Decide how AI answers cut off by the length limit are charged (for whether a refused remix gives the request back)

### Don't write a second pool while one waits for review

**What:** Before Generate Pool writes, check for a pool that is still waiting for review or approved and not handed out, and say so.

**Why:** A pool is written only when subscribers are low on unseen questions, and a hand-out used to follow the same day and close that gate. A pool now waits for review and may be handed out on a later day, so the gate stays open and each Generate writes another full pool on system spend, under the daily cap. The pool page shows what is waiting for one date only.

**Context:** `generateNightlyQuestionPool` in `convex/internal/ai.ts` returns early only when no subscriber is low. `by_poolDate_and_poolStatus` finds a date's pool; waiting pools on other dates need a scan or a small index. The commented-out crons in `convex/crons.ts` can't be switched back on as written for the same reason.

**Effort:** S
**Priority:** P3
**Depends on:** None

### Remove what is left of prompt blueprints

**What:** Delete the admin blueprint functions, the blueprint seed rows and the arguments kept for one release.

**Why:** Nothing reads a prompt blueprint since the short brief replaced them. The leftovers were kept so an admin page that was open during that deploy keeps working, and they read as live code.

**Context:** `convex/admin/promptBlueprints.ts` (six functions, no caller); the `promptBlueprints` rows and upsert in `convex/seed.ts`; `blueprintSlug` on `admin/ai:generateAIQuestions` (accepted and ignored; `convex/generation_quality.test.ts` has the test to delete with it); `blueprintId` on `createGenerationRun`; `DEFAULT_BLUEPRINT_SLUG` and the migration stage that seeded it. Keep the `promptBlueprints` table and `generationRuns.blueprintId`: older runs point at a blueprint row. Regenerate `convex/_generated/api.d.ts` after.

**Effort:** S
**Priority:** P3
**Depends on:** One release after the short brief ships

### Move hidden entries to the live row when the move runs

**What:** Make the batches that move people's hidden styles and tones (`reassignUserStylesBatch`, `reassignUserTonesBatch` in `convex/admin/styles.ts` and `tones.ts`) move each entry to the style's or tone's live row at the time the batch runs, not to the id it was scheduled with.

**Why:** Activation schedules these moves from every older version, and the one-time seed schedules its own. Two activations within seconds, or one during the seed's move, can finish in the wrong order and leave an entry on an archived row. The hidden lists leave such an entry out since 0.7.0.0, so that hide silently stops applying.

**Context:** The question batches already check the target is live. Look the target up with `latestActiveVersion` over the slug's versions each batch. Deferred by the owner at ship review (2026-10-14).

**Effort:** S
**Priority:** P3
**Depends on:** None

### List a draft beside a live style that has no version number

**What:** Use the same rule for a missing version number in the admin Styles list as in `byLatestVersion` (`convex/lib/taxonomy.ts`), which counts it as 0.

**Why:** `listStyles` in `convex/admin/styles.ts` lists drafts newer than the live row with `(doc.version ?? 1) > (live.version ?? 1)`. A live style saved before versions existed, with a version-1 draft beside it, never lists that draft, so it can't be activated from the Styles page.

**Context:** The one-time seed leaves such a pair alone, because only one of the two rows is live. Add a case to `convex/admin_taxonomy_versions.test.ts`. Deferred by the owner at ship review (2026-10-14).

**Effort:** S
**Priority:** P3
**Depends on:** None

## Quality check

### Measure the flag before leaning on it

**What:** Set a bar for how often a flagged question is one the owner would have kept, and measure it on the blind set. Consider marking a hold in the admin lists only above a confidence.

**Why:** On the 60 questions the owner had labeled, the check flagged 3 and the owner had rejected 2 of them. That is too few to say how often a flag is wrong, and a wrong flag stays until an admin acts.

**Context:** `evals/judge.mjs` prints, for each label group, how many questions the check would flag and how many of those the owner kept (`flagged`, `flaggedKept` in `evals/judgeRecord.mjs`). The rule is `flagsQuestion` in `convex/lib/qualityCheck.ts`: any hold at any confidence, or any safety flag.

**Effort:** S
**Priority:** P2
**Depends on:** The owner's labels on the blind set

### Check published questions whose check never landed

**What:** Give `checkPendingQuestions` a way to reach generated questions that were published at once and have no verdict: the ones the nightly pool wrote before it was held for review.

**Why:** The backfill covers the review queue only. A fill's or pool's question from before, whose check failed twice or that was saved while the check was off, stays unchecked and shows no flag, which looks the same as a question the check kept. New ones are held, so the backfill reaches them.

**Context:** `heldQuestionsWithoutCheck` in `convex/internal/qualityCheckData.ts` reads pending questions that are held for review. Widening it to every live generated question would also check the library the owner picked by hand and could flag those, so it needs a start date or a marker for "published without review". `checkQuestion` logs when it gives up on a question.

**Effort:** S
**Priority:** P3
**Depends on:** None

### Don't pay for a check twice

**What:** Mark a question while its check is running and when its check fails, so a backfill run and a scheduled check (or its retry) don't both send it, a question whose check keeps failing isn't sent again on every backfill run, and a question an admin has already rejected isn't checked at all. Don't retry an answer that was cut off by the output cap.

**Why:** Two checks for one question cost about 1 cent each and only the first verdict is kept. A question whose answer can never be read stays at the head of the backfill's list and is paid for on every run, and with 50 of them the backfill never reaches the rest. A cut-off answer would be cut off again five minutes later.

**Context:** `awaitsCheck` in `convex/internal/qualityCheckData.ts` only looks for a saved verdict, and nothing on a question records a failed attempt. `saveQualityCheck` refuses a second verdict after it has been paid for, and the action reports it as skipped. `checkQuestion` in `convex/internal/qualityCheck.ts` retries every failure once; `wasCutOffFailure` in `convex/lib/generationRunner.ts` tells a cut-off apart. The backfill also reads at most 5,000 pending rows a run and doesn't say when it stopped short of the end of the queue.

**Effort:** S
**Priority:** P4
**Depends on:** None

### Small things from the quality check's adversarial review

**What:** (1) Cut a style, tone or topic definition on whole characters, as the check's note is. (2) Drop the verdict when a question's style, tone or topic is changed by id alone. (3) Keep two `evals/judge.mjs` runs from writing the same judged file at once.

**Why:** (1) A definition cut in the middle of an emoji may be refused by the database, and then no question of that style can be checked. (2) The verdict is tied to the slugs, and `updateQuestion` accepts a `styleId` with no slug; the admin pages always send both. (3) Each run rewrites the file from its own copy, so one can drop the other's paid verdicts.

**Context:** (1) `shortDefinition` in `convex/lib/taxonomyDefinitions.ts`; text that has no such character comes out the same, so the eval baselines don't move. (2) `sameJudgedSubject` in `convex/lib/qualityCheck.ts`. (3) `evals/generate.mjs` already takes a lock file per run name.

**Effort:** S
**Priority:** P3
**Depends on:** None

### Give the quality check its own daily cap

**What:** Count checks against a daily budget of their own, instead of system spend.

**Why:** A check costs about 1 cent a question, more than generating a feed question does, and system spend is what the daily email runs on. On the user budget instead, checks would cut what people can generate in a day to about a third, which is why they aren't there.

**Context:** `judge` in `convex/internal/qualityCheck.ts` charges every check to system spend; `convex/lib/aiSpend.ts` has the two spend classes and their caps. The owner chose system spend during the v0.6.0.0 review, with this as the follow-up. The specifics are in the owner's private plan doc ("Security follow-ups (private)").

**Effort:** M
**Priority:** P2
**Depends on:** None

### Before a keep publishes a question (issue #345, Phase C)

**What:** Decide what, besides the check's own answer, stands between a generated question and the public library, and how the `publish` mode is switched on.

**Why:** In record mode a wrong verdict only misleads a reviewer. Once a keep publishes, the check is the only reader, so it shouldn't be the only gate, and a deployment that already has `QUALITY_CHECK_MODE=publish` set shouldn't start publishing the moment the code ships.

**Context:** `wouldPublish` in `convex/lib/qualityCheck.ts` is the rule (a keep at confidence 5, no reasons, no safety flags), and the blind set's pass rule in `evals/judgeRecord.mjs` is the bar it has to clear first. Today `publish` records only. The verdict is taken off every question document people's apps get (`withoutVerdict` in `convex/lib/questionAccess.ts`), which holds as long as every new query that returns a question does the same: keeping verdicts in their own table would make that structural. The question goes to the judge as a JSON string. The specifics of what a second gate should cover are in the owner's private plan doc ("Security follow-ups (private)").

**Effort:** M
**Priority:** P2
**Depends on:** The blind set passing

## Access control

### Remove the uncalled public getLikedQuestions query

**What:** `api.core.questions.getLikedQuestions` has no callers; the Liked page uses `getQuestionsByIds`.

**Why:** Less public surface to keep safe. It is visibility-checked today, so this is cleanup, not a hole.

**Context:** Several tests in `convex/question_access.test.ts` use it as their read path; switch them to `likedRelations` or `getQuestionsByIds` and add it to the removed list in `convex/public_api_lockdown.test.ts`.

**Effort:** S
**Priority:** P3
**Depends on:** None

## Review consistency

### Close a remaining review-consistency gap in shared views

**What:** One kind of shared view can show wording that hasn't been through review in some conditions. The specifics are in the owner's private plan doc ("v0.4.6.0 follow-ups").

**Why:** Shared views should only show reviewed or public wording.

**Context:** Deferred during the v0.4.6.0 review.

**Effort:** M
**Priority:** P1
**Depends on:** None

### Finish review consistency for author-written questions

**What:** Bring a few remaining admin and author review paths in line with v0.4.6.0, including letting an approval see an author's later rewording. The specifics are in the owner's private plan doc ("v0.4.6.0 follow-ups").

**Why:** v0.4.6.0 fixed the main author edit path; a few related paths still need the same checks.

**Context:** Deferred during the v0.4.6.0 review.

**Effort:** M
**Priority:** P2
**Depends on:** None

### Keep an admin's draft when a queued question changes

**What:** In the admin review queue, keep an admin's unsaved text when the question gets a new revision, and show a "question changed" notice instead of replacing it. Show the server's readable message when a stale save is refused.

**Why:** Since v0.4.6.0 the text box reloads with the current wording when the question changes, which drops anything the admin was typing.

**Context:** `src/app/admin/questions/page.tsx` (queue textarea keyed by revision, `handleUpdateField`). Deferred during the v0.4.6.0 review.

**Effort:** S
**Priority:** P3
**Depends on:** None

## Privacy

### Document the signed-out session id and regenerate it on revoke

**What:** Mention on the privacy/cookie page that signed-out likes and views carry a random session id (saved only with consent, in memory for one page load otherwise). Generate a new id in `revokeConsent`.

**Why:** Visitors who decline cookies still send an unsaved per-page-load id. After revoking and re-consenting, the pre-revocation id is saved again.

**Context:** `src/hooks/useStorage.ts` `useSessionId`, `revokeConsent`; `src/pages/InfiniteScrollPage.tsx`, `src/app/question/page.tsx`, `src/app/history/page.tsx` send it. Owner chose to keep the id for like de-duplication.

**Effort:** S
**Priority:** P2
**Depends on:** None

## Question review

### Make Approve and Reject in the review queue undoable

**What:** The queue's Approve and Reject resend the question's style and tone, so `updateQuestion` counts them as other edits and saves the review as not undoable. Count only fields that actually changed (compare with `before`), or have the queue send just the status. Then offer undo for question reviews in the admin UI.

**Why:** A mistaken Reject on a question someone was emailed can only be fixed by approving it: moving it back to pending now hides it.

**Context:** `convex/admin/questions.ts` `updateQuestion` (`hasOtherEdits`), `src/app/admin/questions/page.tsx` `handleApprove`, undo in `convex/admin/pruning.ts`. Also from the v0.3.0.0 review: add tests for undo restoring `heldForReview`, for the queue's "+" badge at `PENDING_QUEUE_LIMIT + 1`, and positive cases for active topic ids; and reword the `isUnlistedAiQuestion` comment (undo can also restore the marker).

**Effort:** S
**Priority:** P2
**Depends on:** None

### Filter the daily email's and duplicate detection's searches to live questions

**What:** The daily email looks for a question near the reader's taste with an unfiltered vector search (top 100), then drops ineligible rows. Held questions fill that window, and after the v0.5.0.0 library reset so do retired ones, which keep their embeddings. The email then falls back to generating a new question even when an unsent library question exists. Admin duplicate detection has the same gap: its nearest-5 search isn't filtered, so retired near-duplicates can crowd a live pair out and new pending groups can be made of retired questions. Filter both searches by status.

**Why:** Each email fallback is a paid generation and adds another held question, and when generation is paused the email has nothing to send. Missed duplicates stay in the library.

**Context:** `convex/internal/newsletter.ts` (`ctx.vectorSearch("question_embeddings", ...)`, marked `gstack-shortcut(dec-55096c6c…)`) and the detection scan in `convex/internal/ai.ts`; the index has `status` in `filterFields`, and the reset keeps each embedding row's status in step. Check production first for embedding rows with no status (legacy), which a status filter would exclude. Deferred again by the owner during the v0.5.0.0 review.

**Effort:** S
**Priority:** P2
**Depends on:** A read-only production check

### Decide what exact-text dedupe does with held and rejected questions

**What:** `insertGeneratedQuestions` skips any candidate whose fingerprint matches an existing question, including held and rejected ones, so that text can never be saved again by the nightly pool or the feed.

**Why:** Unreviewed and rejected rows quietly block good text.

**Context:** `convex/internal/generation.ts` `insertGeneratedQuestions`. Needs a product decision (reuse, promote or keep blocking) per status.

**Effort:** M
**Priority:** P3
**Depends on:** Owner decision

### Keep the fingerprint on submissions pruned from public

**What:** Record whether a user-written question was public when it was pruned, and keep its fingerprint if so, like a pruned library question or a retired public duplicate.

**Why:** Since v0.4.3.0 only library questions keep a fingerprint, and a pruned submission counts as private, so pruning one (and the private fingerprint cleanup) drops it. Generation can then save the exact text of a submission an admin pruned.

**Context:** `isPrivateUserQuestion` in `convex/lib/questionAccess.ts`; `approvePruning` in `convex/admin/pruning.ts`; `updateQuestion` in `convex/admin/questions.ts` (status pruned); `clearPrivateQuestionFingerprintsPage` in `convex/internal/migrations.ts`. Pruned rows don't record their earlier status, so this needs a marker (like `duplicateWasPublic`) set when pruning, and the cleanup and the private-question rule must leave marked rows alone. Accepted by the owner during the v0.4.3.0 review (decision 7290f0f8).

**Effort:** M
**Priority:** P3
**Depends on:** None

### Show readable errors on the admin review and duplicates pages

**What:** Admin mutations in `convex/admin/questions.ts` throw plain `Error`s, which production shows as "Server Error". Throw `ConvexError` with a code and message (as the AI limits do) and read it with `convexErrorData` on the client. Include the duplicates page's "question held for review" guard, and show which group member is held.

**Why:** In production an admin can't tell why a review or duplicate resolution was refused.

**Context:** `convex/admin/questions.ts` (`deleteDuplicateQuestions`, `updateQuestion`), `src/app/admin/duplicates/page.tsx`, `convex/lib/errorData.ts`.

**Effort:** S
**Priority:** P3
**Depends on:** None

### Record a reason when a question is rejected in the review queue

**What:** Let Reject in the review queue take the four editorial reasons, and have the brief read them.

**Why:** The brief shows the model questions the owner rejected, with the reason for each. It reads retired questions whose approved prune review has `editorialReasons` (`readBriefExamples` in `convex/internal/generation.ts`). Reject in the queue saves the question as private with a free-text reason and writes no such row, so nothing rejected there reaches a prompt, and every generated question now passes through that queue.

**Context:** Only the prune page's flag form writes `editorialReasons` (`convex/admin/pruning.ts`). Until the labeled rejects are imported with their reasons (issue #349), production has none, and the "rejected" section of the prompt is empty. Either store the queue's reasons where the brief already reads, or have `readBriefExamples` also read AI questions rejected in review. A person's own submission must stay out either way (`isUserWrittenQuestion`). Add a test that a queue rejection shows up in the next prompt for its style.

**Effort:** M
**Priority:** P2
**Depends on:** None

## Remix drawer

### Clean up abandoned remix drafts on the server

**What:** Remove remix drafts nobody saved or discarded, on the server instead of relying on the drawer. Cover: a question created by a cancelled remix whose cleanup delete fails or never runs (the page reloads first); a finished remix left when the drawer unmounts without Save or Discard; and a cancelled Remix Again whose update landed, which leaves the text the person rejected until they press Save or Discard.

**Why:** Since v0.4.4.0 the drawer deletes a cancelled remix's question itself, but that delete is a best-effort browser call. When it can't run, the draft stays in the person's stash with no signal.

**Context:** `handleRemix` and `handleCancelRemix` in `src/components/remix-question-drawer/remix-question-drawer.tsx`; `addPersonalQuestion` / `deletePersonalQuestion` in `convex/core/questions.ts`. One option is a draft flag set by the drawer and cleared on Save, with a scheduled job expiring old drafts. Deferred during the v0.4.4.0 review.

**Effort:** M
**Priority:** P2
**Depends on:** None

### Find the author the same way in all personal question mutations

**What:** Switch `deletePersonalQuestion` and `updatePersonalQuestion` to `findCanonicalUser`, like `addPersonalQuestion`.

**Why:** They look the author up by email with `.unique()`, which throws for people with duplicate user records and doesn't normalize the email. For them, a question they just created can't be updated or deleted, so Discard and the drawer's cleanup of a cancelled remix fail.

**Context:** `convex/core/questions.ts`; `findCanonicalUser` in `convex/lib/users.ts`. Add tests with duplicate user records that share an email. Deferred during the v0.4.4.0 review.

**Effort:** S
**Priority:** P2
**Depends on:** The author-edit review guards branch, which also changes `updatePersonalQuestion`

### Keep the previous remix's settings when keeping it

**What:** When "Keep Previous Remix" restores the earlier remix, also restore the style, tone and tags it was written with, and keep that remix visible (dimmed) while Remix Again runs instead of hiding it behind the spinner.

**Why:** Today Save after "Keep Previous Remix" stores the earlier text with whatever style and tone are selected now, and the person can't see what Cancel will bring back.

**Context:** `handleCancelRemix` and `handleSave` in `src/components/remix-question-drawer/remix-question-drawer.tsx`. Record the settings with each saved remix. Deferred during the v0.4.4.0 review.

**Effort:** S
**Priority:** P3
**Depends on:** None

### Close small remix drawer gaps

**What:** (1) Treat an AI remix that comes back blank (`addPersonalQuestion` returns `null`) as a failure instead of showing a Save button that does nothing. (2) Disable the style, tone and tag controls while a remix runs, so a run's text isn't saved under settings picked mid-run. (3) Move focus to Cancel if Remix becomes disabled after the AI limit updates following a cancel, and move focus to Save or Remix when a run finishes while Cancel had focus.

**Why:** Each leaves the drawer in a confusing state for some people. (1) and (2) predate v0.4.4.0; (3) are edge cases of the focus handling added in it.

**Context:** `src/components/remix-question-drawer/remix-question-drawer.tsx`. Deferred during the v0.4.4.0 review.

**Effort:** S
**Priority:** P3
**Depends on:** None

## Analytics

### Don't count a merged signed-out like again after unlike/re-like

**What:** The sign-in merge marks questions liked but writes no signed-in "liked" analytics row, so a later unlike/re-like counts toward `totalLikes` again.

**Why:** Small like inflation for the same person on the same device.

**Context:** `convex/core/questions.ts` `recordAnalytics` dedupes signed-in likes on `by_userId_questionId_event`. Either have `mergeKnownLikedQuestions` insert a userId "liked" row (without raising `totalLikes`) per merged question, or also treat a prior like from the same session id as a prior like.

**Effort:** S
**Priority:** P3
**Depends on:** None

## Performance

### Batch the cleanup when a popular question is deleted

**What:** `removeQuestionReferences` deletes every `userQuestions` row for the question and reads every pending duplicate group, all in the delete's own transaction. Delete the question (and its embedding) inline, then clean the rest with a scheduled, paginated internal mutation, like `cleanDanglingQuestionReferencesPage`.

**Why:** A question seen by many thousands of people, or a very large duplicate backlog, would make the delete exceed Convex's per-transaction limits and fail. Reading every pending group also makes deletes conflict with a running duplicate-detection job.

**Context:** `convex/lib/questionReferences.ts`, called by admin `deleteQuestion` and `deletePersonalQuestion`. About 3 rows per question and ~70 pending groups today. Deferred in the v0.3.1.0 review.

**Effort:** S
**Priority:** P3
**Depends on:** Real usage growth

### Read reviewed questions for the admin list by index

**What:** `getQuestions` walks `by_creation_time` newest first and filters out pending rows, so each load reads every pending question newer than the 100th reviewed one.

**Why:** The scan grows with the review backlog and would hit Convex's read limit if thousands of questions waited for review.

**Context:** `convex/admin/questions.ts` `getQuestions`. Query `by_status` per reviewed status and merge by `_creationTime`, or add an indexed review field. Negligible at about 400 questions.

**Effort:** S
**Priority:** P3
**Depends on:** A growing review backlog

## Tests and docs

### Test saving the session id when consent arrives after page load

**What:** Add a `useLocalStorageContext` test that mounts without consent, rerenders with consent, and checks the in-use id is saved unchanged and survives a remount.

**Why:** That is the usual first-visit path, and a refactor of `useSessionId`'s effect deps would break it without failing any test.

**Context:** `src/hooks/useStorage.session.test.tsx`; a ready stub was proposed in the v0.1.0.0 review.

**Effort:** S
**Priority:** P3
**Depends on:** None

## Completed

### Say the right thing on /credits for a lost dispute or a refund that took nothing back

**What:** The "on hold" text says credits are paused until the dispute is settled, which is wrong once it is lost; the "refunded" text says credits were taken back, which is wrong for a purchase saved for review or one whose credits were already spent.

**Why:** A buyer reading the page after the fact gets a sentence that isn't true.

**Context:** `src/app/credits/page.tsx`; `core/creditPurchases:getMine` would need to return `disputeStatus` or `creditsApplied`. Found in the v0.14.0.0 ship review (noted below the blocking floor).

**Effort:** S
**Priority:** P3
**Depends on:** None
**Completed:** 2026-12-14. The credits page shows the current balance after a refund and distinguishes a reversed payment from an open dispute.

### Rate-limit opening checkout and the return check

**What:** Give `core/credits:startCheckout` and `core/credits:confirmCheckout` a per-person limit with the existing convex-helpers rate limiter.

**Why:** Each call makes a Stripe API request, so a signed-in script could use up the account's Stripe rate limit.

**Context:** `convex/lib/aiRateLimit.ts` has the limiter. Found in the v0.14.0.0 ship review; skipped by the owner as a note.

**Effort:** S
**Priority:** P3
**Depends on:** None
**Completed:** 2026-12-14. Per buyer, checkout starts refill at five per minute and return checks at ten per minute, with independent limits.

### Ignore refunds and disputes for charges that aren't packs

**What:** `purchaseForCharge` in `convex/internal/credits.ts` makes a `pending` purchase row for any refunded or disputed charge, also ones that aren't pack sales.

**Why:** Only matters once the Stripe account sells anything else; the rows would pile up.

**Context:** Charges don't carry the payment intent's metadata, so the check needs the payment intent or the session. Found in the v0.14.0.0 ship review; skipped by the owner as a note.

**Effort:** S
**Priority:** P4
**Depends on:** Selling anything else through Stripe
**Completed:** 2026-12-14. Unknown payments need matching pack metadata on the Stripe payment intent before a refund or dispute can create a pending purchase. Lookup failures return 500 for retry.

### Launch credit packs

**What:** Checkout is closed while `PACKS_ENABLED` (Convex) or `VITE_PACKS_ENABLED` (frontend) is off, so each purchase check below needs both on for the deployment it runs on. In order:
1. Get Stripe's approval for Managed Payments with an eligible tax code on the pack's product. If Stripe refuses, stop and decide before launch.
2. On the test deployment, set `STRIPE_SECRET_KEY` (test key), `STRIPE_PRICE_ID` and `STRIPE_WEBHOOK_SECRET`, and register the webhook at `https://<deployment>.convex.site/stripe-webhook` for `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `charge.refunded`, `charge.dispute.created` and `charge.dispute.closed`.
3. Turn both flags on there and buy a pack end to end in Stripe test mode. Turn them off again if launch is still pending.
4. On prod, set the live Stripe values, register the webhook the same way, and set `MAX_FREE_AIGEN=20` and `AI_DAILY_PAID_CAP_USD=20`. Deploy Convex before the frontend.
5. Turn both flags on, make one live purchase and refund, and check the `creditPurchases` and `creditLedger` rows. Turn them off again if launch is still pending.
6. Launch: turn both flags on (and leave them on).

**Why:** v0.14.0.0 ships the code switched off. None of these steps can happen before the code is deployed, and selling without them would mean no tax handling, no webhook, or wrong free limits.

**Context:** Deferred from plan: ~/.gstack/projects/tonyisup-break-the-ice/t3-stripe-ai-pack-payments-eng-review-20261129-122524.md (T6, D3). README.md "Stripe setup" lists the env values. The price is flat: $5 for one pack.

**Effort:** M
**Priority:** P1
**Depends on:** Stripe Managed Payments approval
**Completed:** launched 2026-12-14 (code in v0.14.0.0, refund terms in v0.14.2.0). One live purchase and refund checked in `creditPurchases` and `creditLedger`. Disputes and spending a bought credit have not run live yet.

### Narrow the schema once the workspace clean-up has run everywhere

**What:** Drop the 11 team tables, the `organizationId` fields, `kind: "team_prompt"` and the `"organization"` billing subject from `convex/schema.ts`, read per-person rows through the `by_userId_*` indexes instead of `by_userId_organizationId_*`, and remove what kept old apps working: `convex/lib/ignoredWorkspaceArg.ts`, the `core/organizations:getOrganizations` stub and `core/billing:getEffectiveEntitlements`.

**Why:** v0.8.0.0 removed team workspaces but left the schema as it was, because Convex refuses a schema that stored rows don't fit until `removeWorkspaceData` has deleted them.

**Context:** Run `npx convex run internal/migrations:removeWorkspaceData '{"dryRun":true}'` on dev and prod first; every count must be 0. Old cached apps stop sending `organizationId` once their service worker updates. The privacy and data-retention pages still describe organization data, and `public/robots.txt` still disallows the removed `/org` and `/billing` paths; change both in the same release.

**Effort:** M
**Priority:** P1
**Depends on:** removeWorkspaceData run with a clean dry run on every deployment
**Completed:** v0.8.1.0 (2026-11-11). The old-app shims stayed; their removal is the open item "Remove what keeps old apps working".

### Harden generation input handling

**What:** Close a gap in how generation requests are validated. A question count that isn't a number is treated as one question wherever a prompt is built, a matrix fill refuses it, and the admin pool trigger refuses a combination count that isn't a whole number.

**Why:** Found in the v0.3.2.0 review; older than that release. v0.5.0.0 closed the first part.

**Context:** `clampBatchSize` in `convex/lib/promptArchitecture.ts`, `questionsPerCell` in `convex/core/fillMatrix.ts` and `triggerPoolGeneration` in `convex/admin/questions.ts`. The admin preview in `convex/admin/ai.ts` and the feed in `convex/core/ai.ts` rely on the clamp.

**Effort:** S
**Priority:** P2
**Depends on:** None
**Completed:** v0.5.2.0 (2026-10-05)

### Size the per-call spend reservation from the output cap

**What:** Reserve each AI call's budget from its `max_tokens` (times a worst-case price) instead of a flat `RESERVE_PER_CALL_USD` of $0.02.

**Why:** The worst-case call is now 4,300 output tokens, about $0.017 on today's model. If the OpenRouter preset is pointed at a pricier model, which needs no deploy, calls could cost more than they reserve and overshoot the daily cap before settling. Eval runs with `--model` can already name a pricier model on dev: Opus 5.5 averaged about $0.023 a call. The reservation is also what a call is charged when it times out or its response can't be parsed (`keepAiReservation`), since its real cost is never reported.

**Context:** `reserveAiSpend` in `convex/lib/aiSpendGuard.ts`, `convex/lib/aiSpend.ts`, `maxOutputTokens` in `convex/lib/generationRunner.ts`, and the named-model paths in `generateEvalBatch` (`convex/internal/evals.ts`) and `evalQualityCheck` (`convex/internal/qualityCheck.ts`). Deferred during the v0.3.2.0 review (decision 9ce5b30c) and again for eval models in the v0.4.9.0 review (decision 6f390dcf).

**Effort:** M
**Priority:** P3
**Depends on:** None
**Completed:** v0.5.0.0 (2026-10-05)

### Route the remaining schedule path through the shared visibility rule

**What:** One schedule path still applies its own visibility check instead of `canReadQuestion`. The specifics are in the owner's private plan doc.

**Why:** Question visibility should follow one rule everywhere.

**Context:** Add a convex-test case alongside the change.

**Effort:** S
**Priority:** P2
**Depends on:** None
**Completed:** v0.3.0.0 (2026-09-30)
