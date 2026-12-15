import type { Doc } from "../../convex/_generated/dataModel";

type TaxonomyDoc = { _id: string; slug?: string; id?: string };
type QuestionTaxonomy = Pick<Doc<"questions">, "styleId" | "styleSlug" | "style" | "toneId" | "toneSlug" | "tone">;

function hiddenSet(ids: readonly string[] | null | undefined, map: Map<string, TaxonomyDoc>) {
  const idSet = new Set<string>(ids ?? []);
  const slugs = new Set<string>();
  for (const id of idSet) {
    const doc = map.get(id);
    const slug = doc?.slug ?? doc?.id;
    if (slug) slugs.add(slug);
  }
  return { ids: idSet, slugs };
}

function isHidden(
  hidden: ReturnType<typeof hiddenSet>,
  map: Map<string, TaxonomyDoc>,
  id: string | undefined,
  slug: string | undefined,
  legacy: string | undefined,
) {
  // Exact ids always match, including a hidden version the map no longer lists.
  if (id && hidden.ids.has(id)) return true;
  if (hidden.slugs.size === 0) return false;
  // Every version of a style or tone shares its slug, as in convex/lib/questionPreferences.ts.
  const version = id ? map.get(id) : undefined;
  return [slug, legacy, version?.slug ?? version?.id].some((value) => !!value && hidden.slugs.has(value));
}

/**
 * Whether a card belongs to a hidden style or tone. Matches by id and by taxonomy slug, so
 * another version of a hidden style or tone is hidden too.
 */
export function createHiddenTaxonomyMatcher(
  hiddenStyles: readonly string[] | null | undefined,
  hiddenTones: readonly string[] | null | undefined,
  stylesMap: Map<string, TaxonomyDoc>,
  tonesMap: Map<string, TaxonomyDoc>,
) {
  const styles = hiddenSet(hiddenStyles, stylesMap);
  const tones = hiddenSet(hiddenTones, tonesMap);
  return (question: QuestionTaxonomy) =>
    isHidden(styles, stylesMap, question.styleId, question.styleSlug, question.style) ||
    isHidden(tones, tonesMap, question.toneId, question.toneSlug, question.tone);
}
