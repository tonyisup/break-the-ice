import type { OccasionPage, OccasionSummary } from "@/config/occasions";

// Test data shaped like api.core.occasions.getOccasion / listOccasions results.

const label = (name: string, color = "#334155") => ({ name, color });

const card = (id: string, text: string) => ({
  _id: id as OccasionPage["sampleCards"][number]["_id"],
  text,
  style: label("Open Ended", "#0F766E"),
  tone: label("Cozy", "#0891B2"),
  topic: label("Food", "#14B8A6"),
});

const page = (slug: string, name: string, texts: string[]): OccasionPage => ({
  slug,
  name,
  shortName: name,
  tagline: `${name} tagline`,
  seoTitle: `${name} Conversation Starters | Break the Ice(berg)`,
  seoDescription: `${name} questions.`,
  heroHeading: `${name} heading`,
  heroCopy: `${name} intro`,
  accentColor: "#D97706",
  icon: "utensils",
  tips: [`A ${name} tip.`],
  sampleCards: texts.map((text, index) => card(`${slug}-${index}`, text)),
});

export const OCCASION_PAGES: Record<string, OccasionPage> = {
  "dinner-party": page("dinner-party", "Dinner Party", [
    "What meal from someone else's kitchen do you still think about?",
    "What dish would you eat every Sunday?",
    "What smell drops you back into a season of your life?",
  ]),
  "first-date": page("first-date", "First Date", [
    "What's a harmless hill you're willing to die on?",
    "What tiny step do you always take when making coffee?",
  ]),
};

export const OCCASION_SUMMARIES: OccasionSummary[] = Object.values(OCCASION_PAGES).map((occasion) => ({
  slug: occasion.slug,
  name: occasion.name,
  shortName: occasion.shortName,
  tagline: occasion.tagline,
  accentColor: occasion.accentColor,
  icon: occasion.icon,
  preview: occasion.sampleCards[0]?.text ?? "",
}));
