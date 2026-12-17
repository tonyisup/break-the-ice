/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as admin_ai from "../admin/ai.js";
import type * as admin_credits from "../admin/credits.js";
import type * as admin_duplicates from "../admin/duplicates.js";
import type * as admin_feedback from "../admin/feedback.js";
import type * as admin_generator from "../admin/generator.js";
import type * as admin_manual_pruning_test from "../admin/manual_pruning_test.js";
import type * as admin_newsletter from "../admin/newsletter.js";
import type * as admin_occasions from "../admin/occasions.js";
import type * as admin_promptBlueprints from "../admin/promptBlueprints.js";
import type * as admin_pruning from "../admin/pruning.js";
import type * as admin_questions from "../admin/questions.js";
import type * as admin_reports from "../admin/reports.js";
import type * as admin_review from "../admin/review.js";
import type * as admin_styles from "../admin/styles.js";
import type * as admin_tags from "../admin/tags.js";
import type * as admin_tones from "../admin/tones.js";
import type * as admin_topics from "../admin/topics.js";
import type * as admin_users from "../admin/users.js";
import type * as admin_zombieSlugs from "../admin/zombieSlugs.js";
import type * as auth from "../auth.js";
import type * as clerk from "../clerk.js";
import type * as constants from "../constants.js";
import type * as core_ai from "../core/ai.js";
import type * as core_billing from "../core/billing.js";
import type * as core_creditPurchases from "../core/creditPurchases.js";
import type * as core_credits from "../core/credits.js";
import type * as core_feedback from "../core/feedback.js";
import type * as core_generationProgress from "../core/generationProgress.js";
import type * as core_interactions from "../core/interactions.js";
import type * as core_newsletter from "../core/newsletter.js";
import type * as core_occasions from "../core/occasions.js";
import type * as core_organizations from "../core/organizations.js";
import type * as core_packInterest from "../core/packInterest.js";
import type * as core_questions from "../core/questions.js";
import type * as core_styles from "../core/styles.js";
import type * as core_tags from "../core/tags.js";
import type * as core_tones from "../core/tones.js";
import type * as core_topics from "../core/topics.js";
import type * as core_userSettings from "../core/userSettings.js";
import type * as core_users from "../core/users.js";
import type * as crons from "../crons.js";
import type * as data_briefLines from "../data/briefLines.js";
import type * as data_occasionSeeds from "../data/occasionSeeds.js";
import type * as data_occasionSpanish from "../data/occasionSpanish.js";
import type * as data_seriousRelationshipTaxonomy from "../data/seriousRelationshipTaxonomy.js";
import type * as email from "../email.js";
import type * as http from "../http.js";
import type * as instagram from "../instagram.js";
import type * as internal_ai from "../internal/ai.js";
import type * as internal_aiRateLimit from "../internal/aiRateLimit.js";
import type * as internal_aiSpend from "../internal/aiSpend.js";
import type * as internal_credits from "../internal/credits.js";
import type * as internal_devDataCleanup from "../internal/devDataCleanup.js";
import type * as internal_evalData from "../internal/evalData.js";
import type * as internal_evals from "../internal/evals.js";
import type * as internal_generation from "../internal/generation.js";
import type * as internal_generationProgress from "../internal/generationProgress.js";
import type * as internal_migrations from "../internal/migrations.js";
import type * as internal_newsletter from "../internal/newsletter.js";
import type * as internal_newsletterBatch from "../internal/newsletterBatch.js";
import type * as internal_newsletterDelivery from "../internal/newsletterDelivery.js";
import type * as internal_newsletterStart from "../internal/newsletterStart.js";
import type * as internal_occasions from "../internal/occasions.js";
import type * as internal_packInterest from "../internal/packInterest.js";
import type * as internal_qa from "../internal/qa.js";
import type * as internal_qualityCheck from "../internal/qualityCheck.js";
import type * as internal_qualityCheckData from "../internal/qualityCheckData.js";
import type * as internal_questions from "../internal/questions.js";
import type * as internal_stripeWebhook from "../internal/stripeWebhook.js";
import type * as internal_styles from "../internal/styles.js";
import type * as internal_subscriptions from "../internal/subscriptions.js";
import type * as internal_tones from "../internal/tones.js";
import type * as internal_topics from "../internal/topics.js";
import type * as internal_userDeletion from "../internal/userDeletion.js";
import type * as internal_users from "../internal/users.js";
import type * as lib_aiPlanLimits from "../lib/aiPlanLimits.js";
import type * as lib_aiRateLimit from "../lib/aiRateLimit.js";
import type * as lib_aiSpend from "../lib/aiSpend.js";
import type * as lib_aiSpendGuard from "../lib/aiSpendGuard.js";
import type * as lib_aiUsage from "../lib/aiUsage.js";
import type * as lib_brief from "../lib/brief.js";
import type * as lib_credits from "../lib/credits.js";
import type * as lib_curationMetrics from "../lib/curationMetrics.js";
import type * as lib_duplicateFeedback from "../lib/duplicateFeedback.js";
import type * as lib_emails from "../lib/emails.js";
import type * as lib_embeddings from "../lib/embeddings.js";
import type * as lib_errorData from "../lib/errorData.js";
import type * as lib_evalChecks from "../lib/evalChecks.js";
import type * as lib_feedCuration from "../lib/feedCuration.js";
import type * as lib_generationProgress from "../lib/generationProgress.js";
import type * as lib_generationProgressReporter from "../lib/generationProgressReporter.js";
import type * as lib_generationRunner from "../lib/generationRunner.js";
import type * as lib_generatorCost from "../lib/generatorCost.js";
import type * as lib_ignoredWorkspaceArg from "../lib/ignoredWorkspaceArg.js";
import type * as lib_newsletterSending from "../lib/newsletterSending.js";
import type * as lib_newsletterSubscription from "../lib/newsletterSubscription.js";
import type * as lib_occasionQuestions from "../lib/occasionQuestions.js";
import type * as lib_occasions from "../lib/occasions.js";
import type * as lib_openRouterModel from "../lib/openRouterModel.js";
import type * as lib_packOffer from "../lib/packOffer.js";
import type * as lib_personalQuestions from "../lib/personalQuestions.js";
import type * as lib_promptArchitecture from "../lib/promptArchitecture.js";
import type * as lib_qualityCheck from "../lib/qualityCheck.js";
import type * as lib_questionAccess from "../lib/questionAccess.js";
import type * as lib_questionPreferences from "../lib/questionPreferences.js";
import type * as lib_questionReferences from "../lib/questionReferences.js";
import type * as lib_questionReview from "../lib/questionReview.js";
import type * as lib_questionReviewValidators from "../lib/questionReviewValidators.js";
import type * as lib_questionTags from "../lib/questionTags.js";
import type * as lib_questionText from "../lib/questionText.js";
import type * as lib_questionTranslations from "../lib/questionTranslations.js";
import type * as lib_random from "../lib/random.js";
import type * as lib_resend from "../lib/resend.js";
import type * as lib_retriever from "../lib/retriever.js";
import type * as lib_stripe from "../lib/stripe.js";
import type * as lib_styleHelpers from "../lib/styleHelpers.js";
import type * as lib_takeover from "../lib/takeover.js";
import type * as lib_taxonomy from "../lib/taxonomy.js";
import type * as lib_taxonomyDefinitions from "../lib/taxonomyDefinitions.js";
import type * as lib_taxonomyLookup from "../lib/taxonomyLookup.js";
import type * as lib_timezone from "../lib/timezone.js";
import type * as lib_userEngagement from "../lib/userEngagement.js";
import type * as lib_users from "../lib/users.js";
import type * as resend from "../resend.js";
import type * as router from "../router.js";
import type * as seed from "../seed.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  "admin/ai": typeof admin_ai;
  "admin/credits": typeof admin_credits;
  "admin/duplicates": typeof admin_duplicates;
  "admin/feedback": typeof admin_feedback;
  "admin/generator": typeof admin_generator;
  "admin/manual_pruning_test": typeof admin_manual_pruning_test;
  "admin/newsletter": typeof admin_newsletter;
  "admin/occasions": typeof admin_occasions;
  "admin/promptBlueprints": typeof admin_promptBlueprints;
  "admin/pruning": typeof admin_pruning;
  "admin/questions": typeof admin_questions;
  "admin/reports": typeof admin_reports;
  "admin/review": typeof admin_review;
  "admin/styles": typeof admin_styles;
  "admin/tags": typeof admin_tags;
  "admin/tones": typeof admin_tones;
  "admin/topics": typeof admin_topics;
  "admin/users": typeof admin_users;
  "admin/zombieSlugs": typeof admin_zombieSlugs;
  auth: typeof auth;
  clerk: typeof clerk;
  constants: typeof constants;
  "core/ai": typeof core_ai;
  "core/billing": typeof core_billing;
  "core/creditPurchases": typeof core_creditPurchases;
  "core/credits": typeof core_credits;
  "core/feedback": typeof core_feedback;
  "core/generationProgress": typeof core_generationProgress;
  "core/interactions": typeof core_interactions;
  "core/newsletter": typeof core_newsletter;
  "core/occasions": typeof core_occasions;
  "core/organizations": typeof core_organizations;
  "core/packInterest": typeof core_packInterest;
  "core/questions": typeof core_questions;
  "core/styles": typeof core_styles;
  "core/tags": typeof core_tags;
  "core/tones": typeof core_tones;
  "core/topics": typeof core_topics;
  "core/userSettings": typeof core_userSettings;
  "core/users": typeof core_users;
  crons: typeof crons;
  "data/briefLines": typeof data_briefLines;
  "data/occasionSeeds": typeof data_occasionSeeds;
  "data/occasionSpanish": typeof data_occasionSpanish;
  "data/seriousRelationshipTaxonomy": typeof data_seriousRelationshipTaxonomy;
  email: typeof email;
  http: typeof http;
  instagram: typeof instagram;
  "internal/ai": typeof internal_ai;
  "internal/aiRateLimit": typeof internal_aiRateLimit;
  "internal/aiSpend": typeof internal_aiSpend;
  "internal/credits": typeof internal_credits;
  "internal/devDataCleanup": typeof internal_devDataCleanup;
  "internal/evalData": typeof internal_evalData;
  "internal/evals": typeof internal_evals;
  "internal/generation": typeof internal_generation;
  "internal/generationProgress": typeof internal_generationProgress;
  "internal/migrations": typeof internal_migrations;
  "internal/newsletter": typeof internal_newsletter;
  "internal/newsletterBatch": typeof internal_newsletterBatch;
  "internal/newsletterDelivery": typeof internal_newsletterDelivery;
  "internal/newsletterStart": typeof internal_newsletterStart;
  "internal/occasions": typeof internal_occasions;
  "internal/packInterest": typeof internal_packInterest;
  "internal/qa": typeof internal_qa;
  "internal/qualityCheck": typeof internal_qualityCheck;
  "internal/qualityCheckData": typeof internal_qualityCheckData;
  "internal/questions": typeof internal_questions;
  "internal/stripeWebhook": typeof internal_stripeWebhook;
  "internal/styles": typeof internal_styles;
  "internal/subscriptions": typeof internal_subscriptions;
  "internal/tones": typeof internal_tones;
  "internal/topics": typeof internal_topics;
  "internal/userDeletion": typeof internal_userDeletion;
  "internal/users": typeof internal_users;
  "lib/aiPlanLimits": typeof lib_aiPlanLimits;
  "lib/aiRateLimit": typeof lib_aiRateLimit;
  "lib/aiSpend": typeof lib_aiSpend;
  "lib/aiSpendGuard": typeof lib_aiSpendGuard;
  "lib/aiUsage": typeof lib_aiUsage;
  "lib/brief": typeof lib_brief;
  "lib/credits": typeof lib_credits;
  "lib/curationMetrics": typeof lib_curationMetrics;
  "lib/duplicateFeedback": typeof lib_duplicateFeedback;
  "lib/emails": typeof lib_emails;
  "lib/embeddings": typeof lib_embeddings;
  "lib/errorData": typeof lib_errorData;
  "lib/evalChecks": typeof lib_evalChecks;
  "lib/feedCuration": typeof lib_feedCuration;
  "lib/generationProgress": typeof lib_generationProgress;
  "lib/generationProgressReporter": typeof lib_generationProgressReporter;
  "lib/generationRunner": typeof lib_generationRunner;
  "lib/generatorCost": typeof lib_generatorCost;
  "lib/ignoredWorkspaceArg": typeof lib_ignoredWorkspaceArg;
  "lib/newsletterSending": typeof lib_newsletterSending;
  "lib/newsletterSubscription": typeof lib_newsletterSubscription;
  "lib/occasionQuestions": typeof lib_occasionQuestions;
  "lib/occasions": typeof lib_occasions;
  "lib/openRouterModel": typeof lib_openRouterModel;
  "lib/packOffer": typeof lib_packOffer;
  "lib/personalQuestions": typeof lib_personalQuestions;
  "lib/promptArchitecture": typeof lib_promptArchitecture;
  "lib/qualityCheck": typeof lib_qualityCheck;
  "lib/questionAccess": typeof lib_questionAccess;
  "lib/questionPreferences": typeof lib_questionPreferences;
  "lib/questionReferences": typeof lib_questionReferences;
  "lib/questionReview": typeof lib_questionReview;
  "lib/questionReviewValidators": typeof lib_questionReviewValidators;
  "lib/questionTags": typeof lib_questionTags;
  "lib/questionText": typeof lib_questionText;
  "lib/questionTranslations": typeof lib_questionTranslations;
  "lib/random": typeof lib_random;
  "lib/resend": typeof lib_resend;
  "lib/retriever": typeof lib_retriever;
  "lib/stripe": typeof lib_stripe;
  "lib/styleHelpers": typeof lib_styleHelpers;
  "lib/takeover": typeof lib_takeover;
  "lib/taxonomy": typeof lib_taxonomy;
  "lib/taxonomyDefinitions": typeof lib_taxonomyDefinitions;
  "lib/taxonomyLookup": typeof lib_taxonomyLookup;
  "lib/timezone": typeof lib_timezone;
  "lib/userEngagement": typeof lib_userEngagement;
  "lib/users": typeof lib_users;
  resend: typeof resend;
  router: typeof router;
  seed: typeof seed;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {};
