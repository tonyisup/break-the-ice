# Changelog

All notable changes to Break the Ice are recorded here.

## [0.15.0.0] - 2026-12-14

### Added
- Swipe right to save a question or left to pass in an Occasion. Use Next to move on without voting, Undo to take back a choice, and Shuffle again to replay the deck.
- Switch between Deck and Scroll without losing your place. Touch devices start in Deck and desktops start in Scroll. Your next visit uses the view you chose.

### Changed
- Likes and shares help shape the questions you see in the main feed, including the styles and tones of new AI questions. The feed still makes room for surprises. Passing in an Occasion leaves your main feed alone.

## [0.14.3.0] - 2026-12-14

### Fixed
- Private questions stay with the account that wrote them, even if another account uses the same email address. Editors can no longer see private drafts through old review links.
- Public questions show the reviewed wording and omit the author's original draft and account ID.
- Closing the question form clears the draft and resets the option to submit it for review. If a duplicate or hourly limit prevents a remix from saving, you can still edit it and retry without spending another credit.

### Changed
- Each account can create up to 30 personal questions and submit up to 10 for review per hour. The app checks for repeats among your last 100 questions.
- The app checks public submissions for common contact details, links and abusive wording before human review.

## [0.14.2.0] - 2026-12-11

### Added
- The Terms page says how credit pack refunds work: an unused pack can be refunded in full within 14 days, a pack with used credits can't be unless the law requires it, and requests go to Link support. It also says that Stripe, the merchant of record, may approve refunds under its own policy.
- The account menu has an About link, signed in or out. Before, signed-in people could only find it in the list at the bottom of Settings.
- The About page links to the Privacy Policy and the Terms of Service.

## [0.14.1.0] - 2026-12-04

### Changed
- Routine dependency security updates. React Router, Vite, Vitest, PostCSS and typescript-eslint move to their latest patch releases, and the lockfile picks up patched versions of the packages they pull in. Nothing changes for people using the app.
- `npm run dev` now runs on npm-run-all2, the maintained fork of npm-run-all. The command is the same.
- The share-image, question, page and sitemap functions now type their requests and responses with a small local file instead of the `@vercel/node` package. That package was only used for types, and removing it drops about 130 packages from the install.
- The package.json overrides now use version ranges instead of exact pins, so later patch releases install without another override change.

### Added
- Tests for the share-image and question functions. They check that requests with missing parameters are rejected and that a real PNG renders.

**Not changed:** `@vercel/og` stays at 0.8.6. Versions 1.0.2 and later don't load in Node, so the share images would break.

## [0.14.0.0] - 2026-11-30

### Added
- People who use up their free AI generations can buy a pack of 25 more for $5. "Get 25 more for $5" on the feed's limit card and in the Remix panel opens Stripe Checkout, with Stripe as merchant of record handling sales tax. A signed-out visitor is asked to sign in first. Bought credits never expire and are used only once the month's free generations run out, or while free AI is paused for the day.
- A /credits page that people come back to after paying. It shows the credits arriving, says when the payment is still on its way, and says when a purchase was refunded or is on hold.
- The header, Settings and the Remix panel show how many credits are left. The feed keeps reading ahead while credits remain.
- Paid requests, and the quality checks of the questions they make, have their own daily spend cap (`AI_DAILY_PAID_CAP_USD`, $20 by default). Free use can't use it up, and it doesn't count toward the free budget or the hard cap. Paid spend passing $10 in a day logs an error.
- A paid request that fails or brings back no usable question gives its credit back.
- Refunds take back the refunded share of a pack, and a dispute holds its credits until it is won. A purchase whose amount, currency or pack doesn't match is saved for review with no credits; `npx convex run internal/credits:grantPurchase '{"purchaseId":"<id>"}'` grants it once checked.

### Changed
- A pack is now 25 AI generations for $5, down from the 50 offered while packs weren't on sale.
- The privacy page names Stripe as merchant of record for credit packs.

**Off until launch:** packs stay off until `PACKS_ENABLED=true` is set in Convex and `VITE_PACKS_ENABLED=true` in the frontend. Until then the button records interest as before. Before turning them on: Stripe approves Managed Payments with an eligible tax code on the product; set `STRIPE_SECRET_KEY`, `STRIPE_PRICE_ID` and `STRIPE_WEBHOOK_SECRET`; register the webhook at `/stripe-webhook`; set `MAX_FREE_AIGEN=20` and `AI_DAILY_PAID_CAP_USD=20`; deploy Convex before the frontend; and make one live purchase and refund.

## [0.13.0.0] - 2026-11-29

### Added
- Admins can curate occasion decks on the new Occasions page in the admin portal. Create an occasion, write its page (name, short name, URL, tagline, page heading and intro, search title and description, tips, colour and icon), pick its questions from the library with search and style, tone and topic filters, star up to six as sample cards, reorder them, and publish or unpublish. Only drafts can be deleted, and a published occasion's URL is locked so links keep working.
- A one-time seed copies the eight shipped occasions into the database, each starting with up to 30 of its most-liked public questions: `npx convex run internal/occasions:seedOccasions '{"dryRun": true}'`, then `'{"dryRun": false}'`. It skips occasions that already exist.

### Changed
- An occasion deck in the feed now holds only its hand-picked questions, shuffled. There are no AI top-ups; when the deck runs out you can shuffle it again or browse every question. Choosing a style, tone or topic filter leaves the deck.
- The /occasions pages, the home page's occasion section, the feed's occasion buttons, server-rendered page titles and descriptions, and /sitemap.xml all come from published occasions. Sample cards are real library questions.
- A published occasion stays visible only while it has a public sample card. If its samples are pruned, made private or deleted, it drops off the site and the admin list says why until another question is starred.

### Fixed
- The occasion page and sitemap stop waiting for the database after 1.5 seconds and fall back instead of hanging.

**Deploy order:** deploy Convex to production and run the seed there before the frontend goes live. Until the new Convex functions exist, the home page, the feed and the occasion pages show an error screen; until the seed runs, the occasion pages return 404.

## [0.12.0.0] - 2026-11-28

### Added
- Decks for everyday occasions: first date, dinner party, road trip, date night, family dinner, game night, group chat and meeting new people. Each has its own page at /occasions/<name> with sample questions you can copy, tips, and a button that opens the deck with the right filter already set. /occasions lists them all, and search engines get a title, description and sitemap entry for each page.
- Occasion buttons above the feed. Tap one to filter the deck for that moment, tap it again to clear it, or change any filter to keep the rest of the occasion's settings as ordinary filters.
- Analytics now say which occasion a feed load was for, and send an `occasion_selected` event when someone picks one.

### Changed
- The landing page shows the occasion decks in place of the old "for every kind of room" section, and the header and footer link to /occasions.

This release changes only the frontend; there is no Convex deploy.

## [0.11.0.0] - 2026-11-25

### Added
- A review queue for pending questions at Admin → Review queue. Approve or reject one question or a whole selection at once. Neither asks for a note: a reject can carry optional reasons (awkward wording, unclear answer, style/tone mismatch, repeated construction) and a note. Every decision can be undone. Filter by Claude's verdict or by who wrote the question, and use keyboard shortcuts (J/K, X, A, R, 1–4, ? for the list).
- A Reports page. Questions ranks library questions as top performers or ones that need attention, adjusted for how many views they have. Select questions to copy them with their links for an email, export them as CSV, or prune them (with undo). Styles, Tones, Topics and Models compare likes, hides and time on screen with your approval rate, Claude's keep rate and how often you agreed with Claude.
- A new generator. Pick style × tone cells, one or more AI models (any OpenRouter model id, saved for reuse), an optional topic and direction, and how many questions each call asks for. It shows the call count, an estimated cost at Opus prices and today's budget before you start. Runs continue on the server, at most four calls at a time. Cells fill in as calls finish, and you can review each cell's questions beside the grid. Models show as "Model A", "Model B" and so on until you reveal them, here and in the review queue. Past experiments can be reopened, renamed and given a note.

### Changed
- The admin portal loads as its own bundle, so the public app's JavaScript went from 463 KB to 222 KB (59 KB gzipped).
- Generated questions now record which model wrote them. Questions from before this release show as "Not recorded" in Reports.
- Questions from the generator wait in the review queue and always get Claude's quality check. The old generator published accepted questions straight away, unchecked. It has been removed.
- The Questions page links to the review queue instead of listing pending questions itself.

Deploy Convex before the frontend. The database changes only add tables and fields, so the current site keeps working on the new backend. Until the backend is deployed, the new admin pages fail to load. Production starts with no saved models: add them on the generator page.

## [0.10.0.0] - 2026-11-24

### Added
- People who use up their AI generations now see a "Get 50 more for $5" button on the feed's limit card and in the Remix panel. Nothing is on sale yet. Pressing it says so, charges nothing, and offers to tell them when packs are ready.
- You can see how many people were shown the offer, how many asked for it, and how many want to hear when it is on sale. Run `npx convex run internal/packInterest:summary`. The counts are kept in the database, so people who declined analytics cookies are included.
- A person's answers to the offer are deleted with their account.

Deploy Convex before the frontend. If the frontend goes out first, the offer stays hidden until the backend catches up; the rest of the page works as before.

## [0.9.0.0] - 2026-11-23

### Added
- Admins can choose the hour each subscriber gets the daily email, in Pacific time. A reader whose hour is skipped by the spring clock change gets that day's email in the next hour.
- The admin Newsletter page now lists every user, including people who never subscribed, so you can manage anyone from one place.
- The Newsletter page shows pending sign-ups, which you can remove, and each person's last 14 emails with the reason any of them failed.
- One command clears production sign-in identities and newsletter subscriptions from dev after a production copy. Signing in to dev with the same email links back to that person's data.

### Changed
- Only a deployment with `NEWSLETTER_SENDING_ENABLED=true` sends the scheduled newsletter. Dev can still test real sends from the admin page to the addresses in `NEWSLETTER_TEST_RECIPIENTS`.
- The daily email now goes out on the hour, so the default arrives at 10:00 AM Pacific.
- Subscribing anyone who isn't already subscribed, whether they opted out or never signed up, now asks for confirmation first. A user with no email can't be subscribed.

### Fixed
- Copying production data into dev no longer sends every subscriber a second daily email.
- A failed send is retried only when Resend definitely refused it, so a send with an unknown result can't reach a reader twice. A retry keeps the same question instead of using up a new one, unless that question was made private or retired in the meantime.
- A send that fails late in the evening is still retried after midnight Pacific.
- A batch that dies partway through no longer leaves its deliveries stuck, and it stops after three attempts.
- Saving a user who never chose a newsletter setting no longer records them as unsubscribed.
- The daily job that fills in missing user embeddings no longer fails because of fields on a user's record.

Before deploying, run `npx convex env set NEWSLETTER_SENDING_ENABLED true --prod`. Without it, production stops sending the newsletter.

## [0.8.2.0] - 2026-11-12

### Fixed
- Deleting an account now deletes the person's data. Before, nothing removed anyone. When Clerk deleted an account, the app kept the person's profile, likes, hidden and seen questions, settings, AI usage and their own questions indefinitely. Now Clerk's account-deleted notice clears their name, email and Clerk id at once and stops their daily email, and the rest is deleted in the background. That covers their likes and hidden lists, AI usage, preference data, daily-email records and every question they wrote that isn't public. A question of theirs that was published stays in the library without their name, and analytics events, feedback messages and AI request records stay without their account linked to them.
- A deleted account can't come back. A late update from Clerk, or a page still open on the old session, no longer recreates it, and someone who signs up again with the same email gets a fresh account instead of the one being deleted.
- A daily email batch no longer fails for everyone else in it when one recipient deletes their account mid-send.

### Added
- A one-time clean-up for accounts deleted in Clerk before this release. Run it after the deploy: `npx convex run --prod internal/userDeletion:deleteUsersMissingFromClerk '{"dryRun":true}'` checks every account against Clerk with `CLERK_SECRET_KEY` and lists the Clerk ids it no longer has; read that list, then run it with `false` to delete them. It refuses to delete anything when Clerk has none of the accounts, which means the key is for another Clerk instance. Accounts with no Clerk id, such as people who only signed up for the daily email, are left alone.

### Changed
- The privacy and data-retention pages say account data is deleted as soon as the account is, and name what is kept without the account linked: published questions, counting records, feedback messages, AI request records and records of reviews of a person's questions.

Before deploying, check that the Clerk webhook endpoint is subscribed to `user.deleted`: Clerk only sends the events an endpoint lists, and without it nothing is deleted.

## [0.8.1.0] - 2026-11-11

### Removed
- The team tables and fields are gone from the database: organizations, their members and invitations, collections and their entries, team settings, team topics, schedules and their assignments, coach feedback and grid-fill locks, along with the workspace field on questions, styles, tones, topics, likes, hidden entries and AI usage. Team prompts and an organization paying for someone are no longer possible values. The 0.8.0.0 clean-up that emptied them is removed too, now that a dry run reported nothing left on every deployment.
- The privacy and data-retention pages no longer describe organization data, and `robots.txt` no longer lists the removed `/org` and `/billing` pages.

### Changed
- Likes, hidden entries, AI usage and the Settings lists are read straight from each person's own rows, and the feed, the AI and the admin pages read every style, tone, topic and question without skipping team ones, since none remain.
- An app that was open before 0.8.0.0 still works: the workspace it sends is still accepted and ignored, and its account menu still gets an empty workspace list.

Deploy this only after the 0.8.0.0 clean-up's dry run reports 0 for every table on the deployment: the database refuses a schema that stored rows don't fit, so the deploy fails rather than losing data if any are left. Rolling back to 0.8.0.0 needs nothing restored.

## [0.8.0.0] - 2026-11-11

### Removed
- Team workspaces are gone: organizations and their members and invitations, shared collections, the weekly schedule and its question grid (grid fill and Auto-fill), the coach's daily view and its feedback, Team prompts and their topic previews, and the Team plan with its pricing and checkout pages. Everyone now uses the app as themselves, with the same AI allowance (`MAX_FREE_AIGEN`, default 10 a cycle). The organization side of billing goes too; a subscription a person pays for is still recorded on their account.
- The "Public question feed" banner and the "For teams" link on the landing page. "Teams" no longer appears as an audience in the page description or the share image.

### Changed
- Old links to `/pricing` open the home page.
- When someone uses up their AI questions, the feed says how many they had and the day more become available, instead of offering the Team plan. Settings shows "AI Usage" with this cycle's count, without a plan tile.
- A question, style, tone or topic a team owned no longer shows anywhere: not by link or share image, not in the feed, the daily email, the nightly pool, the review queue, style examples or the style and topic pickers, and the AI never writes with one. Its author can't edit, publish or delete it, and an admin can't approve it. The rows stay until the clean-up below deletes them.
- An app that was open before this release keeps working: what it saves lands in the person's own lists, and the workspace it still sends is ignored.
- Team-plan payments Clerk reports for an organization are logged with their ids and otherwise ignored.

### Added
- A one-time clean-up deletes what team workspaces left behind. Run it after the deploy: `npx convex run --prod internal/migrations:removeWorkspaceData '{"dryRun":true}'` lists how many rows would go from each table; the same command with `false` deletes them, and a dry run afterwards should report 0 everywhere. It deletes every organization, membership, invitation, collection, schedule, coach feedback row and team topic, the questions, styles, tones and topics a team owned, the likes, hidden entries and AI usage counted inside a workspace, and anyone's like or hidden entry of a team's question, style or tone. A person's own questions, likes, hidden entries and usage are otherwise kept, and no account is deleted.

Before deploying, switch off the Team plan in Clerk and confirm no organization is still paying: an app loaded before this release can still open Clerk's Team checkout, and the clean-up deletes the organization rows that hold their Clerk ids. The database schema still declares the team tables and fields; a later release drops them once the clean-up has run on every deployment. If this release is rolled back before the clean-up runs, nothing needs restoring.

## [0.7.0.0] - 2026-10-14

### Added
- Every question the AI writes now comes from one short brief: who the questions are for, one line for each style, tone and topic, and the owner's own decisions as the standard. A prompt shows up to ten questions of the style the owner kept, up to six the owner rejected with the reasons, and one kept question from each of six other styles. The feed, the daily email, the nightly pool, grid fill, the admin preview, a team's topic preview and remix all use it, and each run records which wording wrote its prompt (`brief-v2`, or `remix-v2` for a remix).
- Admins can write the Prompt Line for each style, tone and topic, the one line the AI reads about it, and a Set Form for a style whose questions all follow one pattern, such as either/or. The admin pages say which fields the AI reads and which it doesn't.
- A one-time step gives each shared style, tone and topic its line, and a style its set form. Run it straight after the deploy, after taking a backup: `npx convex run --prod internal/migrations:seedBriefLines '{"dryRun":true}'`, then `npx convex run --prod internal/migrations:seedBriefLines '{"dryRun":false}'`. Where a style or tone still has a copy from before versions existed beside its numbered row, the copy is archived, and its questions and people's hidden entries move to the live row. A dry run once the move is done reports no changes.
- The pool page counts the questions waiting for review beside the ones ready to assign, marks each question Waiting for review, Available, Not approved or Distributed with a link to review it, and assigns the pool for the date on screen, so a pool approved a day late can still be handed out.

### Changed
- Every generated question waits for review before anyone else sees it: grid fills and the nightly pool now too, as the feed and the daily email already did. The person a feed or daily-email question was made for still gets it. The pool hands out only approved questions. A grid cell whose question is waiting counts as taken, and the schedule planner says so after a fill. For now that includes any AI question for the cell's style and tone that waits for review, one from someone's feed too.
- A grid fill with no topic chosen writes questions for the style and tone alone, instead of under a random topic, and on a grid with topics along one side each cell is written under its own topic. The planner's control reads One topic or No topic.
- After a grid fill the planner says how many questions it wrote and that they show once reviewed, how many cells already had a question waiting, and how many cells couldn't be filled and can be tried again later.
- A style with a set form can save a question as short as three words ("Tea or coffee?"); other styles keep the six-word minimum.
- A team's notes and an admin's tags go into the prompt as quoted lines the AI keeps to and takes no other instruction from, and a team's topic preview shows the AI none of the owner's rejections. The questions a reader has just seen are passed on without the reader's own or a team's, and a note the model adds unasked isn't stored.
- The admin Styles and Tones lists show the live version and every newer draft, marked Live or Draft. Creating or editing an entry saves a draft for an admin to activate, and activating a version moves questions and hidden entries from every older version.
- Settings no longer tidies the hidden styles and tones when it opens. The lists it reads hold only what it can show, so a hide on an older copy is kept until the step above moves it.
- The quality check and the eval judge read the same line the AI is given.
- The eval scripts refuse a run or judged file made with the eval's own brief, which the app's brief replaces.

### Removed
- The admin generator's prompt blueprint menu: the brief replaced blueprints. Their data stays for one release, so a page open during the deploy keeps working.
- `node evals/generate.mjs --brief` and `node evals/judge.mjs --brief`.

Between the deploy and the one-time step, entries are read by their old description, no style has its set form, and a style or tone someone hid on the old copy of a doubled entry doesn't show as hidden. If this release is rolled back, leave the archived copies archived and keep the schema's new optional fields (`brief`, `form`, `promptLabel`): Convex refuses a schema that stored rows don't fit.

## [0.6.1.0] - 2026-10-12

### Added
- A second way of asking the model for questions can be tried against the app's prompt. `node evals/generate.mjs <run> --brief` generates the eval seeds from a short brief: who the questions are for, one line for each style, tone and topic (`evals/brief.json`), and the owner's own keeps and rejects as the standard. The model, the temperature and the save step's checks stay the same; only what is asked differs.
- Blind pairs. `node evals/pairs.mjs build <name> <run-a> <run-b>` sets one question from each of two runs side by side for the same seed, with nothing that says which run wrote which, and `score` reads the owner's choices with a rule fixed beforehand: whole rounds only, at least three, and an exact sign test below 0.05.
- Picking the best of a batch. `node evals/select.mjs draw <name> <judged-name>` takes the questions the judge is surest of from each batch, adds one at random from the rest as a control, and writes the cards for the owner to label blind. `score` applies the blind set's rule: at most 1 reject in 20 of the picked cards, on at least 60.
- `node evals/judge.mjs` takes three new options. `--context` shows the judge the owner's decisions beside each question, and a question the owner has already decided on is shown only the decisions made before that one. `--model` judges with another OpenRouter model, to measure it against the same labels. `--brief` describes a question to the judge with the brief's own lines, for questions the brief wrote.
- `node evals/generate.mjs <run> --seeds <name>` generates from another seeds file. `evals/seeds-new-cells.json` holds 24 combinations of the same styles, tones and topics that the first 20 seeds don't use, eight questions each.
- The run records of the first two blind tests: `pairs1-app`, `pairs1-brief` and `cells-brief` under `evals/runs/`.

### Changed
- `evals/README.md` describes each procedure and records what the two tests found. In 72 blind pairs the owner picked the short brief's question 29 times and the app's 16 (p = 0.07), which by the rule shows no difference, though 12 of 19 seeds leaned to the brief. The first pick-the-best set failed its rule: the owner rejected 20 of the 68 picked cards (29%), the same share as of the controls, so the judge's picks were no better than the rest of the batch.
- A failed `npx convex run` is reported by the tool's own last lines, never by its command line: npm's notices are dropped, and a call that printed nothing is reported by how it ended.
- A `--brief` run keeps none of a failed call's output in its record, only the step the call broke at and a known error code, because the call's arguments hold a prompt that quotes the owner's decisions. The output is still shown on screen.
- A run generated with `--brief` is judged only with `--brief`, and `judge.mjs` and `generate.mjs` name the flag to rerun with when a rerun asks for something else than the name was made with.
- Nothing in the app changes. The quality check's own prompt and model are the same, and the eval-only options run only where `EVALS_ENABLED` is set.

## [0.6.0.0] - 2026-10-06

### Added
- Claude can check every generated question. Set `QUALITY_CHECK_MODE=record` in the Convex environment (it is off by default) and each new question from the feed, the daily email, matrix fill and the nightly pool gets a verdict a few seconds after it is saved: keep or hold, the reasons (the same four the review queue uses), safety flags, a confidence from 1 to 5 and a one-sentence note. This release only records. Nothing about who can see a question changes.
- The verdict shows in the admin review queue and on a question's page. A keep the check is sure enough of to publish unread (confidence 5, no reasons, no safety flags) is marked "Would publish". The admin's lists of reviewed questions mark a hold or a safety flag.
- On the schedule grid, signed-in members of a team see a "Flagged" mark on a question the check held, or raised a safety concern about, with the reasons and note in its details, until an admin acts on the question. Auto-fill Week and the coach-feedback suggestions leave flagged questions out, and Auto-fill says so when nothing else is left for the week.
- `npx convex run internal/qualityCheck:checkPendingQuestions '{"dryRun":true}'` lists the questions waiting in the review queue with no verdict, and with `false` checks up to 50 of them. A run stops early when the provider isn't answering.
- `node evals/judge.mjs <name> <run>...` runs the same check on dev over an eval run's questions. With the owner's labels in a git-ignored file it prints how often the owner rejected what the check would publish and kept what it would flag, and applies the pass rule for a blind set: at most 1 reject in 20 of the questions the check would publish.

### Changed
- A check costs about 1 cent and is charged to system spend. With recording on, a day of generation at the default budgets can add up to about $2 of checks, under the same hard cap as the daily email.
- Changing a question's wording, style, tone or topic drops its verdict, whether from the question page, the pool page or an undo. A new version of the same style keeps it.
- Question documents sent to people's apps no longer carry `safetyFlags` (always an empty list on generated questions until now) or the new verdict. Admin pages still get both.
- A generation run can no longer be saved without the prompt blueprint it came from. Only a check's run has none.
- The check and the eval harness read the same short definitions of a style, tone and topic, and the two eval scripts that call dev share one guard that refuses any other deployment.
- The README describes the switch, what recording shows to whom, what it costs and how to switch it off. `evals/README.md` describes measuring the check, with the first numbers: on 60 questions the owner had already labeled, the check would publish 21, one of which the owner had rejected, and flag 3, two of which the owner had rejected.
- If this release is rolled back after checks have run, keep the schema's additions: Convex refuses a schema that stored rows don't fit. Setting the mode back to `off` stops new checks and hides every flag, with no deploy.

## [0.5.3.0] - 2026-10-06

### Added
- An eval baseline on the model the app uses. Three runs of the eval seeds on Claude Opus 5.5 (300 questions) are pooled as `evals/runs/v0-5-2.json`, so a later change is compared with `node evals/compare.mjs v0-5-2 <run>` and no longer reports a model change. None of the seven primary rates differs detectably from the earlier Gemini 3.8 Flash baseline: pass 75% (was 78%), 0 of 60 calls unusable, yield 100%.

### Changed
- `evals/README.md` names `v0-5-2` as the official baseline and keeps `v0-3-2` as the earlier one. It notes the one quality question that shifts between them (`single_ask`), and its example commands use placeholder run names so they can't rewrite a committed run.

## [0.5.2.0] - 2026-10-05

### Fixed
- A request for new questions that gives a count that isn't a number is handled the same way everywhere, which finishes the check 0.5.0.0 started. The feed and the admin preview write one question. A matrix fill refuses it with "The number of questions to generate isn't a valid number." before it picks a topic, claims the cell or uses one of the team's fills.
- Starting a pool run from the admin tools refuses a combination count that isn't a whole number of one or more, before anything is generated.

### Changed
- One feed request writes five questions at most. The feed page already asked for no more. The server now holds every caller to that, and the page and the server read the same limit, so they can't drift apart.
- A matrix fill writes one question per cell, which is what the schedule page asks for. The server no longer accepts a higher count per cell.

## [0.5.1.0] - 2026-10-05

### Fixed
- The per-person daily limit on AI requests (40 a day across feed generation, remix and team topic previews) now resets at midnight in Los Angeles all year, on the same day the daily AI budget uses. It was a fixed 24-hour window, which reset at 1am during daylight time and drifted on the days the clocks change, so the limit and the budget disagreed about where a day ends. Requests already counted today carry over.
- A matrix fill that stops at a call that timed out now tells the manager how many cells it filled and that they are saved. Before, the provider's own error reached them as a generic server error.

### Added
- A per-person limit on AI calls that don't end in an answer. Each signed-in person has five slots a day for calls that are still running, got no answer (a timeout, or a reply that couldn't be read) or were cut off by the length limit. A running call frees its slot when it is answered; the others keep theirs until the next day. With no slot free, feed generation, remix, team topic previews and matrix fill say so and ask the person to try again later. The daily email, admin tools and the eval harness are not counted.
- `npx convex run internal/aiRateLimit:resetAiUnanswered '{"key":"<Clerk user id>"}'` gives one person their five slots back, for use after a provider incident (add `--prod` after `run` for production). It says whether it found that person's row. A slot that stays held is logged with the `rateLimits` row it belongs to, and the README says how to find the people affected.

### Changed
- A matrix fill checks the person's own slots before it takes one of the team's fills, so a person already at their limit costs the team nothing. A batch fill also stops at the first cell whose answer is cut off by the length limit, as it already did for a timeout, with the same message about how far it got.
- A call is charged to the spend day its slot was counted on, so the two agree for a call that starts right at midnight.
- The README and the team prompts guide describe the limits and the new message.
- If this release is rolled back, delete the `aiRequestDaily` rows in the `rateLimits` table: the earlier code would read their new timestamps as the start of each person's 24-hour window.

## [0.5.0.0] - 2026-10-05

### Changed
- New questions are written by Claude Opus 5.5. The model is named in the code (`GENERATION_MODEL` in `convex/lib/generationRunner.ts`), no longer set through an OpenRouter preset, so a change of model shows in a diff and in every generation run's record. In blind labels of questions from three models, Opus 5.5's were kept most often. A single question takes about 7 seconds and a batch of ten about 17.
- Each call costs about four times what it did on Gemini 3.8 Flash: about 1 cent for one question and 3 cents for ten. `AI_DAILY_BUDGET_USD` and `AI_DAILY_HARD_CAP_USD` are unchanged, so the daily pause comes sooner; raise them in the Convex environment if you want the earlier headroom.
- Each AI call now sets aside an upper estimate of its cost before it runs, from its prompt size and output cap at Opus 5.5's listed price (about 5 to 10 cents), in place of a flat 2 cents. Calls in flight count at that amount until they settle to what they cost, so calls started together can't pass the daily cap on the same remaining budget. A call the provider reports no cost for is charged everything set aside for it. So is a call that times out or whose reply can't be parsed, which 0.4.10.0 charged the flat 2 cents.
- The eval harness generates with the app's default model unless `--model` names another. `evals/README.md` records the blind-label result behind the choice of model, and notes that the `v0-3-2` baseline was generated with Gemini 3.8 Flash, so a run on the default reports a model change until a new baseline is pooled.

### Added
- A one-time cleanup that resets the shared question library to a list of questions to keep. Every other public library question is retired, not deleted: it keeps its text and can be brought back one at a time at `/admin/questions/<id>`. Personal, team and organization questions, questions waiting for review and questions already retired are left alone, and it changes nothing unless every question to keep is a public library question on that deployment. Take a backup, then run `npx convex run internal/migrations:retireLibraryExcept '{"dryRun":true,"keepQuestionIds":["<id>","<id>"]}'` (add `--prod` after `run` for production), check that `kept` is the number of IDs you passed, run it with `false`, and run the dry run again to check that `retired` is 0.
- What the cleanup doesn't give back is listed in the comment on `retireLibraryExcept` in `convex/internal/migrations.ts`; read it before a production run. In short: links to retired questions stop opening, likes and hides of them are dropped, the backup is the only undo for a whole run, and with a small library the feed and the daily email write new questions far more often.

### Fixed
- Batch sizes and spend amounts are checked to be whole or finite numbers before they are used: a count that isn't a number is treated as one question, a call without an output cap is refused, and the spend ledger refuses an amount that isn't finite.
- The README, the tech-stack notes and code comments describe the named model and the new set-aside.

## [0.4.10.0] - 2026-10-05

### Fixed
- Each request to the AI provider is sent once per attempt. The provider client no longer re-sends a failed or timed-out request by itself behind the app's own retry, so a rate limit, a 5xx or a dropped connection gets at most three sends where it could get nine.
- A generation call that times out, or whose reply can't be parsed, now counts toward the daily AI budget at the $0.02 set aside for it. The person's own AI use is still given back, because they got nothing.

### Changed
- A call that times out isn't sent again. Someone waiting on a slow provider gets the failure after about 30 seconds instead of up to 90. The daily email no longer retries a timed-out generation, so a reader whose call stalls gets no email that day.
- A matrix fill and the nightly pool stop at the first call that times out or can't be parsed, the way they already stop when the budget is paused, instead of trying every remaining cell. Cells already filled stay saved.
- When the provider asks for a wait before a retry (`Retry-After`, in seconds or as a date), the app waits up to 20 seconds. A longer wait ends the retries, so the request fails promptly instead of holding its job open.

## [0.4.9.0] - 2026-10-05

### Added
- The generation eval can run any OpenRouter model. `node evals/generate.mjs <run> --model anthropic/claude-sonnet-5.5` generates the same seeds with that model in place of the preset, so a model can be compared with the baseline before production switches to it. A run keeps one model: a rerun without `--model` uses the run's own, and runs that asked for different models aren't pooled as replicates.
- First single runs of three models on the eval seeds: Gemini 3.8 Flash, Claude Sonnet 5.5 and Claude Opus 5.5. At this size none differs detectably from the baseline's 78% pass rate (81%, 74% and 82%). A fourth run records what happened while the preset briefly pointed at an unreleased model: 29% of its calls came back unusable.

### Changed
- `compare.mjs` names the model each side asked for, refuses a run whose calls resolved to more than one model, and refuses a baseline built before one of its setup keys was recorded (rebuild it with `baseline.mjs --force`).
- `generate.mjs` refuses unknown arguments and a flag placed before the run name, holds a lock so the same run can't be generated twice at once, and records nothing when its first call to dev fails. When every seed was refused before generating, it says to fix the setup instead of just rerunning.
- A model name is checked where it reaches the provider, before anything is read or charged.

### Fixed
- The generated Convex API types now include the question text and tag modules added in 0.4.2.0 and 0.4.7.0.

## [0.4.8.0] - 2026-10-03

### Fixed
- Every part of the app now agrees on which questions are retired: a question is retired when it was pruned, including questions an older pruning tool only marked with a prune time. The feed, the next-question picker, newsletters, the pruning queue, admin stats, schedule auto-fill and question picker, and collections all leave retired questions out, and their links no longer open (a retired duplicate of a public question still does).
- Undoing a past review works the same before and after the cleanup below.
- When an author edits a question that was pruned, it goes back to review instead of staying half-retired.

### Added
- A one-time cleanup for questions an older pruning tool marked only with a prune time. Run it right after this deploy, since until then those questions take up space in the feed and schedule pools: `npx convex run internal/migrations:normalizeRetiredQuestions '{"dryRun":true}'` (add `--prod` after `run` for production), check the counts and listed question ids, then run it with `false`, and run the dry run again to check that `markedPruned` and `prunedAtCleared` are 0.

## [0.4.7.0] - 2026-10-02

### Changed
- Questions people write can have up to 20 tags of up to 50 characters each. The server checks this when a question is saved, trims and lowercases tags, and drops blanks and repeats. Too many tags, or a tag that's too long, gets a clear message ("Questions can have up to 20 tags." or "Tags can be up to 50 characters.").
- The remix drawer applies the same limits as you add tags, and checks the tags before remixing, so a remix whose tags can't be saved doesn't use up an AI request.

## [0.4.6.0] - 2026-10-02

### Fixed
- An author's edits now go back through review consistently. An admin review started before the edit has to reload, and an earlier review can't be undone over it. Views keep showing the wording that was reviewed, including for questions approved without separately saved reviewed text.
- Authors can't edit or resubmit a question that was merged into another as a duplicate, and can't edit, resubmit or delete a question that other questions were merged into. They see a readable message asking them to contact an admin, including on the liked page.
- Embeddings follow the reviewed wording. Questions that aren't public keep none, an approval that makes a question public embeds its wording once, and the missing-embedding backfill also covers public questions whose wording is the author's own.
- Undoing an older review checks the author's wording too, and an older review that didn't record it can't make a question public.
- The admin review queue's text box shows a question's current wording after an author edits it.

### Added
- A one-time cleanup that removes embeddings non-public author-written questions still hold. Once this deploy is settled, run its dry run: `npx convex run internal/migrations:clearPrivateQuestionEmbeddings '{"dryRun":true}'` (add `--prod` after `run` for production), then run it with `false`, and run the dry run again to check that `cleared` is 0. It reports counts only.
- A database index for finding the questions merged into a question.

## [0.4.5.0] - 2026-10-02

### Fixed
- Team prompt refusals now say what went wrong instead of "Server Error". Managers see a readable message when the schedule is already published or completed, the day is no longer a delivery day, a topic field is blank or too long, or the chosen style or tone isn't available to their workspace.
- When the AI's topic preview options can't be used, the manager gets a readable "try again" message, and the request counts toward usage because the provider already charged for it.
- Topic previews refused for a blank or over-long field no longer use up one of the person's AI requests.
- Team prompts, their topics and their assignments are now credited to the account whose manager role was checked, which matters for people with more than one sign-in linked to the same email.
- The Team prompt composer switches to an available style or tone when the one it had picked stops being offered, so "Pick another one" works. It keeps your pick while the options briefly reload.
- Error messages that pass through more than one server step are read correctly, so they show their readable text instead of a generic error.

### Changed
- The topic field limits (100 characters for the name, 1,000 for guidance and boundaries) live in one place shared by the composer and the server.

## [0.4.4.0] - 2026-10-02

### Fixed
- Cancelling a remix now really cancels it. A cancelled remix no longer lands in your stash, and starting another remix right after cancelling creates one question instead of two. A cancelled remix can't finish the next remix's spinner or show its text with Save enabled. If the cancel arrives while the question is being created, that question is removed.
- Closing the drawer or leaving the page while a remix is running no longer saves the remix in the background.

### Changed
- When you remix again and then cancel, the drawer goes back to your previous remix so you can still save or discard it. The button reads "Keep Previous Remix" in that case.
- After a cancel, keyboard focus moves to the button that replaces Cancel (Save, Remix, or the drawer's Cancel when Remix isn't available), so keyboard and screen reader users keep their place.

## [0.4.3.0] - 2026-10-02

### Fixed
- Generation's duplicate check only looks at library questions now. Personal, team and organization questions that aren't public keep no fingerprint: admin edits and reviews (Mark Personal included), pruning, undo and an author's own edits no longer give one or leave one behind, and making one of these questions public fingerprints it from its wording.
- Questions added on the admin questions page get a fingerprint, so generation treats a copy of one as a duplicate.
- The prompt architecture backfill leaves personal, team and organization questions that aren't public alone, and reads the questions table one page at a time, so a re-run can't read most of the table in a single step.

### Added
- A one-time cleanup that removes the fingerprints those questions still hold. Once this deploy is settled, run its dry run: `npx convex run internal/migrations:clearPrivateQuestionFingerprints '{"dryRun":true}'` (add `--prod` after `run` for production), then run it with `false`, and run the dry run again to check that `cleared` is 0. It reports counts only, and reviews made before it ran can still be undone.

## [0.4.2.0] - 2026-10-02

### Changed
- Questions people write can be up to 500 characters: personal questions, questions submitted for the public feed, and Team prompts. The server checks the limit and the text is saved without leading or trailing spaces. Longer text, or a blank question, gets a clear message ("Questions can be up to 500 characters." or "Please enter a question."), and the draft stays in the box so it can be shortened.

### Added
- The question boxes on the add question page, the personal question dialog and the Team prompt composer show a character count (for example 120/500), so the limit is visible before you reach it. Screen readers hear a message when the limit is reached.

### Fixed
- When a question, remix or Team prompt is refused because of its text, the app now says why instead of showing a generic error.
- If saving a remix fails, the remix drawer keeps showing the last remix that was saved, so Save never sends text that wasn't stored. A remix that comes back too long asks you to remix again.
- Updating a personal question with blank text is refused instead of saving an empty question.

## [0.4.1.0] - 2026-10-01

### Fixed
- Generation catches duplicates that differ only in quote style again. The model often writes curly quotes, and the step meant to straighten them changed nothing, so "What’s..." and "What's..." got different fingerprints and exact copies were saved. New AI questions are now saved with straight quotes, and a curly "What’s your favorite..." is rejected as too generic, like its straight form.
- Generation no longer fails a whole batch when two library questions share a fingerprint, for example after approving an old curly-quoted question that has a straight twin. Either copy now counts as the existing question.

### Added
- A one-time recompute for fingerprints saved before this fix. Run its dry run soon after deploying: `npx convex run internal/migrations:recomputeQuestionFingerprints '{"dryRun":true}'` (add `--prod` after `run` for production). It reports how many fingerprints change and lists public library questions that share one after the run (question IDs and status, no text), so extra copies can be retired on the admin duplicates page. Personal, team and organization questions that aren't public are left alone.

### Changed
- Eval runs record whether the model wrote curly quotes before they were straightened, so the curly-quote count in eval summaries still reflects what the model produced. `evals/compare.mjs` no longer warns when a run's questions match more than one library question, since that no longer changes what gets saved.

## [0.4.0.0] - 2026-10-01

### Added
- You can now measure what the question generator produces and test a prompt or model change against a baseline. `evals/` runs 20 fixed seeds through today's prompt builder and model on the dev deployment, without saving anything, and scores every question with Jev for quality, safety and duplicates (within a batch, across batches of the same style, and against the library). Three replicate runs are pooled into the baseline `evals/runs/v0-3-2.json` (pass rate 78.3%, 95% interval 73.3–82.6%), and `evals/compare.mjs` tests later runs against it on seven primary rates with an exact test. See `evals/README.md`.
- The eval's Convex functions only run on a deployment that sets `EVALS_ENABLED=true` (dev).

## [0.3.2.0] - 2026-09-30

### Fixed
- AI questions generate again. The AI model thinks before it answers, and that thinking counted against the length limit added in 0.2.0.0, so most answers were cut off partway: feed questions, the daily email's fallback question and admin previews failed. The limit now leaves room for the thinking. On the development server, one-question requests went from 0 of 6 to 8 of 8 succeeding, and five-question batches from about half failing to 6 of 6.
- A remix that gets cut off now fails and can be tried again, instead of showing half a question.

## [0.3.1.0] - 2026-09-30

### Fixed
- Deleting a question now removes what only made sense for it: its search vector, people's seen, liked, hidden and emailed marks, its collection entries, and pending pruning reviews and duplicate groups, so those admin queues no longer fill with items that can't be resolved. Analytics and review history are kept.
- The daily email picks another question if the one it chose is deleted while the email is being prepared, instead of sending a link that doesn't open.
- Duplicate detection, the daily email and pool assignment no longer create new rows for a question that was just deleted.

### Added
- A one-time cleanup for references left behind by questions deleted before this release (orphan search vectors, per-person marks, collection entries, pending pruning reviews and duplicate groups). Its dry run reports what it would change: `npx convex run internal/migrations:cleanDanglingQuestionReferences '{"dryRun":true}'`.

### Changed
- Marking a question as emailed looks its row up by index instead of scanning every row.

## [0.3.0.0] - 2026-09-30

### Changed
- New AI questions from the feed and the daily email now wait for review before anyone else sees them. The person they were made for still gets them, and anyone with the link or the email can open them, but they stay out of the shared feed, collections, daily-email picks and team schedules until an admin approves them. Matrix fill, the nightly pool and admin tools still publish directly.
- AI questions are written from the current version of each style, tone and topic, including its example questions. An older style, tone or topic ID (from before an admin edit) now resolves to the current version in prompts, remix and feed requests.
- New questions are no longer steered toward ones you liked before, which was producing near-duplicates.
- An AI answer that is empty, unreadable or has no questions in it gets one more try (a second generation call, counted toward the daily AI spend cap). Answers cut off by the length limit, and requests the AI provider rejects, are not retried.
- The admin review queue has its own list, oldest first, and shows when more questions are waiting than it lists. AI questions are labelled, and their Reject button hides the question from everyone. Approving or rejecting ends the hold: moving a question back to pending later hides it.
- Share pages and share images for questions waiting for review are kept out of search engines and aren't cached for long, so a rejected question doesn't linger.

### Added
- Each AI generation run records how many questions it parsed, saved, skipped as duplicates and rejected. A run that saves nothing is marked failed with the reason.

### Fixed
- Editing a style or tone in admin no longer wipes its example questions, failure modes and other prompt settings, and the new version keeps its safety notes.
- Share images no longer fail for a style or tone that has more than one version, and never show another organization's copy of a style.
- Approving or editing a question keeps its style and tone version instead of switching to an old one.
- An AI answer that was paid for but couldn't be used keeps counting toward your allowance, even when its retry is stopped by the daily pause.
- Resolving duplicates can't retire a public question in favor of a hidden one, and waits until a question held for review has been approved or rejected.
- Inline edits and Remix in the admin review queue work for every queued question, not just recent ones.
- A feed request for a topic that is no longer available fails clearly instead of quietly ignoring the topic.
- The Liked page no longer offers "Add to collection" for a question waiting for review (it failed and could leave an empty collection behind).

### Removed
- The internal "questions similar to ones you liked" lookup, and three unused internal style and topic lookups.

## [0.2.0.0] - 2026-09-29

### Added
- A daily spending cap on AI. The daily budget ($1 by default) is one shared pool for all signed-in users, not an allowance per person: once their combined spend on generation they can start (new feed questions, remix, matrix fill, team topic previews) reaches it, that generation pauses for everyone for the rest of the day. The daily email and admin tools keep working up to a separate hard cap ($5 by default). Both are Convex environment variables (`AI_DAILY_BUDGET_USD`, `AI_DAILY_HARD_CAP_USD`) you can change without a deploy.
- Every tracked generation call (feed questions, remix, matrix fill, team and admin previews, the daily email) records what it actually cost, which model answered, and its token counts, on its generation run. Embedding calls and the admin image generator are not tracked or counted toward the cap.
- Limits on how fast one person can ask for AI: a burst of 10, then about one every two minutes, and at most 40 a day. Matrix fill is limited per team: one full grid at once, then 100 cells a day.

### Changed
- When AI is paused or you've hit a limit, the feed keeps showing saved questions and tells you why instead of offering an upgrade. Remix and the schedule page show the same plain message.
- Questions over 1,000 characters can't be remixed, and every AI request is capped in size and in how long an answer it can ask for.
- An AI answer that was already paid for but couldn't be used now counts toward your monthly AI allowance, unless the app's own length limit cut it off.

### Fixed
- Matrix fill stops and says why when the budget is paused or the team's limit is reached, instead of quietly skipping every cell.
- Matrix fill and topic preview errors on the schedule page are readable instead of raw error codes.

## [0.1.0.0] - 2026-09-29

### Fixed
- Private and team questions stay private everywhere. Likes, history, analytics and remix now check who can see a question before linking or returning it, so someone who has another person's private question ID can't like it, pull it into their history, or get it remixed.
- Likes count once. Repeated likes from a signed-in person, or from a signed-out visitor in the same browser, no longer inflate a question's like count, the admin like rate, or its show count. Signed-out likes on a question are also capped per hour, so switching browsers or sessions can't raise them without limit. One exception remains: after a signed-out like is merged into your account at sign-in, unliking and re-liking that question can count it again.
- Signing in no longer loses what you did while signed out. Your liked, hidden and viewed questions go to your personal workspace first, and they are cleared from the browser only after the server confirms and only if nothing changed meanwhile.
- Merging signed-out history again after a failed or repeated sign-in no longer double-counts views.
- A failed remix refunds the same allowance it used. Remixing a gym's public question uses your own allowance unless you are a member of that gym.
- View durations are capped at 10 minutes, so one bad report can't skew a question's average. History timestamps that can't be real are ignored.
- Your liked list, history and remix find your account by sign-in ID, so they keep working after an email change.

### Changed
- The signed-out session ID is now saved in the browser (with cookie consent), so a signed-out like counts once per browser rather than once per page load. Signed-in activity no longer carries that ID.

### Removed
- Public backend endpoints that could leak questions or spend AI credits without a check: the old AI preview, generate and newsletter endpoints, the similar-question and next-by-embedding queries, the discard endpoint, and the unused random style and tone queries. Nearest-question search, tag setup and Instagram posting now run on the server only.
