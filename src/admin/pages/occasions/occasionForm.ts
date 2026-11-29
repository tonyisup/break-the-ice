import { ConvexError } from "convex/values";
import type { OccasionCopy } from "@convex/lib/occasions";

/** A label as the occasion queries return it. */
export type Label = { name: string; color: string } | null;

/** A library question as the picker lists it. */
export type PickableQuestion = {
  _id: string;
  text: string;
  totalLikes: number;
  totalShows: number;
  style: Label;
  tone: Label;
  topic: Label;
};

export type PickerFilters = {
  search: string;
  style: string;
  tone: string;
  topic: string;
  hideAdded: boolean;
};

export const EMPTY_PICKER_FILTERS: PickerFilters = { search: "", style: "", tone: "", topic: "", hideAdded: true };

/** A URL name from an occasion's name: "Game Night!" → "game-night". */
export function slugify(name: string): string {
  return name
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60)
    .replace(/-+$/g, "");
}

/** The form's fields, from a stored occasion. */
export function formFromOccasion(occasion: OccasionCopy): OccasionCopy {
  return {
    slug: occasion.slug,
    name: occasion.name,
    shortName: occasion.shortName,
    tagline: occasion.tagline,
    seoTitle: occasion.seoTitle,
    seoDescription: occasion.seoDescription,
    heroHeading: occasion.heroHeading,
    heroCopy: occasion.heroCopy,
    accentColor: occasion.accentColor,
    icon: occasion.icon,
    tips: [...occasion.tips],
  };
}

export function sameCopy(a: OccasionCopy, b: OccasionCopy): boolean {
  return JSON.stringify(formFromOccasion(a)) === JSON.stringify(formFromOccasion(b));
}

/** The names each label kind takes across the library, sorted, for the picker's filters. */
export function labelOptions(questions: PickableQuestion[], kind: "style" | "tone" | "topic"): string[] {
  return [...new Set(questions.map((question) => question[kind]?.name).filter((name): name is string => !!name))].sort(
    (a, b) => a.localeCompare(b),
  );
}

/** The library questions the picker shows for its filters. */
export function filterPickable(
  questions: PickableQuestion[],
  filters: PickerFilters,
  inDeck: ReadonlySet<string>,
): PickableQuestion[] {
  const words = filters.search.toLowerCase().split(/\s+/).filter(Boolean);
  return questions.filter((question) => {
    if (filters.hideAdded && inDeck.has(question._id)) return false;
    if (filters.style && question.style?.name !== filters.style) return false;
    if (filters.tone && question.tone?.name !== filters.tone) return false;
    if (filters.topic && question.topic?.name !== filters.topic) return false;
    const text = question.text.toLowerCase();
    return words.every((word) => text.includes(word));
  });
}

/** Moves the item at `index` one place up or down; out of range leaves the list as it is. */
export function moveItem<T>(items: readonly T[], index: number, direction: "up" | "down"): T[] {
  const other = direction === "up" ? index - 1 : index + 1;
  if (index < 0 || other < 0 || other >= items.length) return [...items];
  const next = [...items];
  [next[index], next[other]] = [next[other], next[index]];
  return next;
}

/** The message to show for a failed call: the server's own words when it gave some. */
export function errorMessage(error: unknown, fallback: string): string {
  if (error instanceof ConvexError && typeof error.data === "string") return error.data;
  return fallback;
}
