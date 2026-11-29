import { v } from "convex/values";

/*
 * Occasion decks: hand-picked sets of library questions for a moment such as a first date
 * or a road trip. The admin portal curates them; the public /occasions pages and the feed's
 * occasion picker read the published ones. Shared by Convex and the app (as @convex/lib/occasions).
 */

/** The icons an occasion can show. The app maps each name to a lucide icon (OccasionIcon). */
export const OCCASION_ICONS = [
  "sparkles",
  "utensils",
  "car",
  "heart",
  "home",
  "dice",
  "message-circle",
  "users",
  "coffee",
  "plane",
  "gift",
  "party-popper",
  "briefcase",
  "graduation-cap",
  "tent",
  "music",
] as const;
export type OccasionIconName = (typeof OCCASION_ICONS)[number];

export const occasionStatus = v.union(v.literal("draft"), v.literal("published"));
export type OccasionStatus = "draft" | "published";

/** An occasion deck holds at most this many questions. */
export const MAX_OCCASION_QUESTIONS = 500;
/** The occasion page shows at most this many sample cards. */
export const MAX_OCCASION_SAMPLES = 6;
/** Fewer sample cards than this leaves the occasion page looking thin; the admin warns. */
export const RECOMMENDED_OCCASION_SAMPLES = 4;
export const MAX_OCCASION_TIPS = 6;

/** Longest text each field takes. */
export const OCCASION_FIELD_LIMITS = {
  slug: 60,
  name: 60,
  shortName: 30,
  tagline: 160,
  seoTitle: 90,
  seoDescription: 200,
  heroHeading: 140,
  heroCopy: 400,
  tip: 200,
} as const;

export const DEFAULT_OCCASION_ACCENT = "#0E7490";

const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const HEX_COLOR_PATTERN = /^#[0-9a-fA-F]{6}$/;

/** The editable copy of an occasion, as the admin form sends it. */
export type OccasionCopy = {
  slug: string;
  name: string;
  shortName: string;
  tagline: string;
  seoTitle: string;
  seoDescription: string;
  heroHeading: string;
  heroCopy: string;
  accentColor: string;
  icon: string;
  tips: string[];
};

export const occasionCopyFields = {
  slug: v.string(),
  name: v.string(),
  shortName: v.string(),
  tagline: v.string(),
  seoTitle: v.string(),
  seoDescription: v.string(),
  heroHeading: v.string(),
  heroCopy: v.string(),
  accentColor: v.string(),
  icon: v.string(),
  tips: v.array(v.string()),
};

export function isOccasionSlug(slug: string): boolean {
  return slug.length <= OCCASION_FIELD_LIMITS.slug && SLUG_PATTERN.test(slug);
}

/** Trims every field and drops empty tips. */
export function normalizeOccasionCopy(copy: OccasionCopy): OccasionCopy {
  return {
    slug: copy.slug.trim().toLowerCase(),
    name: copy.name.trim(),
    shortName: copy.shortName.trim(),
    tagline: copy.tagline.trim(),
    seoTitle: copy.seoTitle.trim(),
    seoDescription: copy.seoDescription.trim(),
    heroHeading: copy.heroHeading.trim(),
    heroCopy: copy.heroCopy.trim(),
    accentColor: copy.accentColor.trim(),
    icon: copy.icon.trim(),
    tips: copy.tips.map((tip) => tip.trim()).filter(Boolean),
  };
}

/** Problems that stop the copy being saved at all, one message each. */
export function occasionCopyErrors(copy: OccasionCopy): string[] {
  const errors: string[] = [];
  if (!isOccasionSlug(copy.slug)) {
    errors.push("The URL name takes lowercase letters, numbers and single dashes, like first-date.");
  }
  if (!copy.name) errors.push("Give the occasion a name.");
  const limits: [keyof typeof OCCASION_FIELD_LIMITS, string, string][] = [
    ["name", copy.name, "Name"],
    ["shortName", copy.shortName, "Short name"],
    ["tagline", copy.tagline, "Tagline"],
    ["seoTitle", copy.seoTitle, "Search title"],
    ["seoDescription", copy.seoDescription, "Search description"],
    ["heroHeading", copy.heroHeading, "Page heading"],
    ["heroCopy", copy.heroCopy, "Page intro"],
  ];
  for (const [key, value, label] of limits) {
    if (value.length > OCCASION_FIELD_LIMITS[key]) {
      errors.push(`${label} is longer than ${OCCASION_FIELD_LIMITS[key]} characters.`);
    }
  }
  if (!HEX_COLOR_PATTERN.test(copy.accentColor)) errors.push("The accent colour must look like #E11D48.");
  if (!(OCCASION_ICONS as readonly string[]).includes(copy.icon)) errors.push("Pick one of the listed icons.");
  if (copy.tips.length > MAX_OCCASION_TIPS) errors.push(`An occasion takes at most ${MAX_OCCASION_TIPS} tips.`);
  if (copy.tips.some((tip) => tip.length > OCCASION_FIELD_LIMITS.tip)) {
    errors.push(`Each tip must be at most ${OCCASION_FIELD_LIMITS.tip} characters.`);
  }
  return errors;
}

/** How many of a deck's questions, and of its sample cards, anyone can see. */
export type OccasionDeckCounts = { publicQuestions: number; publicSamples: number };

/**
 * What a published occasion page needs that a draft may still lack. Visitors see a published
 * occasion only while it has a public sample card, so a deck whose samples all stop being
 * public (pruned, made private, deleted) drops off the site until one is starred again.
 */
export function occasionPublishBlockers(copy: OccasionCopy, deck: OccasionDeckCounts): string[] {
  const blockers: string[] = [];
  const required: [string, string][] = [
    [copy.shortName, "a short name"],
    [copy.tagline, "a tagline"],
    [copy.seoTitle, "a search title"],
    [copy.seoDescription, "a search description"],
    [copy.heroHeading, "a page heading"],
    [copy.heroCopy, "a page intro"],
  ];
  for (const [value, label] of required) {
    if (!value) blockers.push(`Add ${label}.`);
  }
  if (deck.publicQuestions === 0) blockers.push("Add at least one public question.");
  else if (deck.publicSamples === 0) blockers.push("Star at least one public question as a sample card.");
  return blockers;
}
