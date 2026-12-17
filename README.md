# Break the Ice

[breaktheiceberg.com](https://www.breaktheiceberg.com/)

Break the Ice is an icebreaker app: conversation starters for friends, dates, families and
parties. Browse a scrolling feed, filter by style, tone, or topic, and save questions to use
again. Occasion decks (first date, dinner party, road trip and so on) are hand-picked sets of
library questions, listed at `/occasions`, each with its own page at `/occasions/<slug>`;
`/app?occasion=<slug>` shows just that deck, shuffled. Admins curate them at
`/admin/occasions` (page copy, questions, sample cards, order, publishing); they live in the
`occasions` table ([`convex/admin/occasions.ts`](./convex/admin/occasions.ts)), and
`internal/occasions:seedOccasions` copies in the eight decks the app first shipped with.

### Spanish question cards

The occasion picker, samples and decks support English, Español and Bilingual.
The browser remembers the choice in `questionLanguage`. Shared links can request
`?lang=es` or `?lang=both` without changing the recipient’s saved preference.
Liked cards use the same question IDs and can be searched in either language.
The general feed, app controls and Remix remain in English.

The [starter translations](./convex/data/occasionSpanish.ts) are visible on exact
English matches after deployment. No backfill, API key or translation call is needed.
In **Admin → Occasions**, open a deck and select **Needs Spanish review**. Review
the starter wording, edit or hide it, or add Spanish to a new question. The editor
saves one override per question and language in `questionTranslations` across
all decks. Hidden drafts and translations whose English has changed stay out of
public responses. Readers see the English with a “Solo en inglés” note instead.
Reload an already open deck to pick up editorial changes.

With analytics consent, PostHog records `question_language_changed`,
`occasion_sample_copied` and `occasion_card`. The last event includes the
selected language, deck, view, position and action, including impressions and shares.
These events omit question text.

### Question curation

The admin tools support question editing, generation, pruning review, and duplicate review.
AI generation is implemented in the [generation runner](./convex/lib/generationRunner.ts).
Every question is asked for with one short prompt, the [brief](./convex/lib/brief.ts): who the
questions are for, one line for the style, the tone and the topic (the "Prompt Line" on each
admin page, or the description until one is written), and questions the owner kept and
rejected, read from the library. A rejected question is shown only when the review that retired
it gave an editorial reason. A style with a set form, like either/or, keeps questions as short
as three words; every other style needs six. A topic is a theme chosen on purpose: a question
asked for with no topic is written for the style and tone alone.

Duplicate reviews also guide the brief. From the last 60 duplicate reviews, it shows up
to two duplicate pairs and two distinct pairs involving the requested style. Both questions
must still have their reviewed wording and be public library questions. Retired copies with
public links qualify. Undo removes a decision from future examples. Only the decision and
recognized preset describe the pair to the model. Free text and optional notes stay in admin.

In **Admin → Duplicates**, a suggested similarity cutoff appears when at least five eligible
pairs of each kind support a useful split. It balances the share of duplicates caught and the
share of distinct pairs left alone. The counts describe previously reviewed pairs only.
Use **Use suggested cutoff** to change the slider for the next scan. The optional AI check
uses the system budget to compare up to 12 pairs within two percentage points below the
cutoff against reviewed examples. It can add pending matches. Only an admin can retire a copy.

For a rollback after duplicate feedback has been used, revert the behavior while keeping
the Convex schema and readers compatible with existing rows. Keep `duplicate_check` in
the generation run purpose and `getGenerationRun` return validator, including for failed
runs. Keep the optional `duplicateCategory` and `duplicateNote` fields on `questionReviews`,
the category validator, and the schema-derived `getReviewHistory` return fields. Disabling
AI checks leaves existing runs and ordinary review metadata in place.

The lines are in [`convex/data/briefLines.ts`](./convex/data/briefLines.ts) and reach the
database through a one-time step, run straight after the deploy that brings the brief:
`npx convex run --prod internal/migrations:seedBriefLines '{"dryRun":true}'`, then
`npx convex run --prod internal/migrations:seedBriefLines '{"dryRun":false}'`. Until
it has run, entries are read by their old description and no style has its set form, and a style
or tone someone hid on the old copy of a doubled entry doesn't show as hidden in Settings, so its
questions can reach them; the seed moves the hidden entry to the live row.

Team workspaces (organizations, collections, schedules, the coach view and the Team plan) were
removed in v0.8.0.0, and their tables and fields left the schema in v0.8.1.0.

## Documentation

- [Occasion swipe controls, feed ranking and how to compare Deck and Scroll](./docs/designs/occasion-swipe-and-curation.md)
- [Generation eval: test a prompt or model change against the baseline (dev only)](./evals/README.md)

## Development

Follow these steps to get the Ice Breaker application running on your local machine.

### Prerequisites

*   [Node.js](https://nodejs.org/) (22 or later)
*   [npm](https://www.npmjs.com/)

### 1. Installation

Clone the repository and install the dependencies:

```bash
git clone https://github.com/tonyisup/break-the-ice.git
cd break-the-ice
npm install
```

### 2. Environment Variables

This project requires both frontend and backend environment variables to be configured.

#### Frontend Variables (`.env.local`)

Create a file named `.env.local` in the root of the project and add the following variables:

```
VITE_CONVEX_URL="your-convex-url"
VITE_CLERK_PUBLISHABLE_KEY="your-clerk-publishable-key"
```

*   `VITE_CONVEX_URL`: You can find this in your [Convex Dashboard](https://dashboard.convex.dev) under **Settings**.
*   `VITE_CLERK_PUBLISHABLE_KEY`: You can find this in your [Clerk Dashboard](https://dashboard.clerk.com) under **API Keys**.

#### Backend Variables (Convex Dashboard)

The following variables need to be set in your [Convex Dashboard](https://dashboard.convex.dev) under **Settings** → **Environment Variables**:

*   `CLERK_JWT_ISSUER_DOMAIN`: You can find this in your [Clerk Dashboard](https://dashboard.clerk.com) under **API Keys**. It should be the "JWT Issuer URL".
*   `OPEN_ROUTER_API_KEY`: Your API key from [OpenRouter](https://openrouter.ai/settings/keys). AI question generation and remix call OpenRouter with this key.
*   `RESEND_API_KEY` or `RESEND_API_TOKEN`: A Resend API key with email-sending permission, required for newsletter verification and delivery.
*   `NEWSLETTER_SENDING_ENABLED`: Set to `true` on production only. Without it, a deployment never sends the scheduled newsletter.
*   `NEWSLETTER_TEST_RECIPIENTS`: Optional, for dev. Comma-separated addresses that **Send Daily Newsletter** in the admin may email from a deployment without `NEWSLETTER_SENDING_ENABLED`.
*   `DEV_DATA_CLEANUP_ENABLED`: Set to `true` on dev only. Never set it on production. It allows the clean-up below.
*   `FEED_CURATION_ENABLED` is optional. Set it to `false` to turn off personalized feed ranking and AI style and tone weighting. Interaction logging continues.

#### After copying production data into dev

The copy brings production Clerk identities and real subscribers with it. This clears both from dev. Emails stay, so signing in to dev with the same email links back to that person's data, and subscriptions for addresses in `NEWSLETTER_TEST_RECIPIENTS` are kept:

```bash
npx convex run internal/devDataCleanup:resetCopiedProductionData          # dry run
npx convex run internal/devDataCleanup:resetCopiedProductionData '{"dryRun": false}'
```

### 3. Running the Application

Once your environment variables are set, you can start the application with the following command:

```bash
npm run dev
```

This starts Vite on port 5170 and `convex dev` in parallel. Convex watches and
synchronizes backend code with the configured development deployment. Configure Clerk
and Convex before starting; the command does not run `setup.mjs`.

Use `npm run dev:frontend` to preview frontend changes against the existing backend
without synchronizing it.

### Validation

- `npm run typecheck` checks the frontend, backend, API routes, and Vite configuration.
- `npm run lint` runs ESLint across `src`, `convex`, and `api`.
- `npm run test:run` runs the Vitest suite once: Convex functions against the real schema
  with `convex-test`, and React code with Testing Library.
- `npm run build` builds the frontend.
- `npm run check` runs all four checks and stops on the first failure.

These checks do not synchronize or deploy backend code. ESLint currently exposes existing
violations, including async event handlers and redundant type assertions; a failed lint
run is a real failure to address, not a successful validation. Until those are fixed,
`npm run check` stops at lint before the tests and build run, so run
`npm run typecheck && npm run test:run` before shipping.

The AI allowance comes from the Convex environment: `MAX_FREE_AIGEN` (default 10). Usage is
counted per person over 30-day cycles. There is one plan; the Clerk billing webhook still
records a subscription a person pays for on their account, and nothing sells one yet.

A person who has used up the allowance sees a "Get 25 more for $5" button on the feed's limit
card and in the Remix panel ([`src/components/PackOffer.tsx`](./src/components/PackOffer.tsx)).
The pack's terms are `PACK_OFFER` in [`convex/lib/packOffer.ts`](./convex/lib/packOffer.ts),
the only place the credits a purchase grants and the price it must have been paid at are set.
Seeing the offer and pressing the button are recorded once per person in the `packInterest`
table; `npx convex run internal/packInterest:summary` prints the counts (add `--prod` after `run`
for production).

Packs are on sale when `PACKS_ENABLED=true` in the Convex environment and
`VITE_PACKS_ENABLED=true` in the frontend's. Until then the button only records the request and
says nothing is on sale. On sale, it opens Stripe Checkout with Stripe Managed Payments as
merchant of record ([`convex/core/credits.ts`](./convex/core/credits.ts)). One credit pays for
one AI request (a feed batch or a remix) once the free allowance is used up, or while the free
budget below is paused; credits never expire. The balance is `credits` on the person's
`userAiUsage` row, and every change is in `creditLedger`. A paid request that fails (billed or
not) or brings back no usable question gives its credit back; its cost still counts toward the
paid cap.

Stripe setup, in the Convex environment: `STRIPE_SECRET_KEY`, `STRIPE_PRICE_ID` (a flat $5 USD
price for one pack, with an eligible Managed Payments tax code on its product) and
`STRIPE_WEBHOOK_SECRET`. Point a Stripe webhook at `https://<deployment>.convex.site/stripe-webhook`
with the events `checkout.session.completed`, `checkout.session.async_payment_succeeded`,
`charge.refunded`, `charge.dispute.created` and `charge.dispute.closed`. The `/credits` page a
buyer returns to also asks Stripe for the session, so credits arrive if the webhook doesn't; the
logs say when that happens. A payment whose amount, currency or pack doesn't match `PACK_OFFER`,
or whose buyer's account is gone, is saved in `creditPurchases` as `needs_review` with no
credits, and logged. Refunds take back the refunded share of a pack; a dispute takes its credits
back until it is won.

Daily AI spend is capped from the Convex environment too, with no deploy needed to change
it. Once the day's spend on generation a signed-in user can start (feed questions, remix)
reaches `AI_DAILY_BUDGET_USD` (default 1), that generation pauses for the rest of the day. Once the day's total spend reaches
`AI_DAILY_HARD_CAP_USD` (default 5), generation for the daily email and admin tools stops
too. Keep the budget below the hard cap. Requests paid with a credit, and the quality checks of
their questions, are paid spend: they count only against `AI_DAILY_PAID_CAP_USD` (default 20),
not the budget or the hard cap, and paid spend passing $10 in a day logs an error. Days run on Los
Angeles time, and each day's totals are in the `aiSpendDays` table. Each tracked generation
call is charged what OpenRouter reports it cost. When OpenRouter reports no cost, the call is
charged everything set aside for it: an upper estimate from its prompt length and output cap,
at least $0.02. A call in flight counts at that estimate until it settles.
A call that times out, or whose response can't be parsed, may still be billed: it is charged
what was set aside for it and isn't sent again, and a nightly pool stops there.
Each signed-in person has five slots a day for calls that are still running, got no answer
this way, or were cut off by the length limit. A running call frees its slot when it is
answered; the others keep theirs until the next day. With no slot free, that person's feed
and remix requests are refused. Calls for the daily email and admin tools hold no slot.
`npx convex run internal/aiRateLimit:resetAiUnanswered '{"key":"<Clerk user id>"}'` gives one
person all five back (add `--prod` after `run` for production). The people affected are the
`rateLimits` rows named `aiUnanswered` with a value below 5 and a `ts` from today; a row's
`key` is the Clerk user id. Each person also gets at most 40 feed and remix requests a day,
counted on the same Los Angeles day.
One feed request writes at most five questions (`MAX_FEED_GENERATION_COUNT` in
[`convex/constants.ts`](./convex/constants.ts)). A count that isn't a number is one question
on the feed and in the admin preview.
An empty or unreadable AI answer is retried once. The retry is a second call with its own
generation run, charged and checked against the cap like the first; answers cut off by the
length limit are not retried.
Embedding calls and the admin image generator are not tracked or counted toward the cap. Per-person
request limits are defined in
[`convex/lib/aiRateLimit.ts`](./convex/lib/aiRateLimit.ts).

Generated questions can be checked by Claude after they are saved. `QUALITY_CHECK_MODE` in the
Convex environment turns this on: `off` (the default) or `record`. (`publish` is reserved for a
later release and only records for now.) In `record`, each new question from the feed, the
daily email and the nightly pool gets a verdict (keep or hold, with reasons, safety
flags and a one-sentence note) a few seconds after it is saved. Nothing about who can see a
question changes, and the verdict isn't part of the question documents people's apps get.
Admins see it in the review queue and on a question's page, and a hold or a safety flag is
marked in their lists. Nobody else sees it. Changing a question's wording, style, tone or topic
drops its verdict.

Each check is a small call, about 1 cent, charged to system spend whoever generated the
question, except that the checks of a request paid with a credit are charged to paid spend,
retry included. That is about twice what generating a feed question costs, so with recording on, a
day of generation at the default budgets can add up to about $2 of checks to system spend,
under the same hard cap as the daily email. One that fails is tried once more five minutes
later. Questions still waiting in the review queue without a verdict can
be checked with `npx convex run internal/qualityCheck:checkPendingQuestions '{"dryRun":true}'`,
then with `false` (up to 50 a run; it stops early if the provider isn't answering). That
doesn't reach a question that was published before it was checked: one the nightly pool
published at once, before it was held for review too, stays unchecked. Setting the mode back
to `off` stops new checks, with no deploy.
Reverting the code after checks have run needs the schema's additions kept, because Convex
refuses a schema that stored rows don't fit.

New AI questions from the feed, the daily email and the nightly pool wait for review in the
admin queue at `/admin/questions`. The person a feed or email question was made for still gets
it, and anyone with the link can open one, but they stay out of the shared feed and the
daily-email picks until an admin approves them. A pool question is handed out only once it is
approved. Because a new question is public only after review, the questions the brief shows
the model as kept are ones a person let through, apart from any the pool published before it
was held. Only the admin tools publish directly.

## Production deploys

The frontend deploys through Vercel. The Convex backend deploys through the
[Deploy Convex production](./.github/workflows/deploy-convex-production.yml) workflow: a merge
to `main` that changes `convex/`, `package.json` or `package-lock.json` runs the typecheck and
the tests, then waits for the owner to approve the `convex-production` environment before
running `npx convex deploy`. It can also be started by hand from the Actions tab.

One-time setup, in the GitHub repository settings under Environments:

1. Create an environment named `convex-production`.
2. Add yourself as a required reviewer.
3. Under deployment branches, choose selected branches and allow only `main`.
4. Add an environment secret `CONVEX_PRODUCTION_DEPLOY_KEY`: a production deploy key from the
   Convex dashboard (production deployment, Settings, Deploy keys).

The workflow refuses to deploy until the environment requires a reviewer and limits its
branches, and refuses a key that is not a production key. A push that adds or changes an index
on a large table asks for a confirmation that CI can't give: deploy that one by hand with
`npx convex deploy`, or stage the index first. One-time data steps (`npx convex run --prod ...`)
are still run by hand after the deploy that brings them.

The daily newsletter only sends where `NEWSLETTER_SENDING_ENABLED=true`, so set it on production
before the first deploy that includes this check, or production stops sending:
`npx convex env set NEWSLETTER_SENDING_ENABLED true --prod`.

Occasion decks moved into the database in v0.13.0.0. Deploy Convex to production and run the
one-time seed there before that frontend goes live:
`npx convex run --prod internal/occasions:seedOccasions '{"dryRun": true}'`, then
`npx convex run --prod internal/occasions:seedOccasions '{"dryRun": false}'`. It skips
occasions that already exist, so running it again is safe. Until the new Convex functions
exist, the home page, the feed and the occasion pages show an error screen; until the seed
runs, the occasion pages return 404.

## Stack

*   **Frontend**: [React](https://react.dev/), [Vite](https://vitejs.dev/), [TypeScript](https://www.typescriptlang.org/)
*   **Backend & Database**: [Convex](https://convex.dev/)
*   **Authentication**: [Clerk](https://clerk.com/)
*   **Payments**: [Stripe](https://stripe.com/) Checkout for AI credit packs, with Stripe Managed Payments as merchant of record
*   **Styling**: [Tailwind CSS](https://tailwindcss.com/)
*   **Animation**: [Framer Motion](https://www.framer.com/motion/)
*   **Testing**: [Vitest](https://vitest.dev/)
