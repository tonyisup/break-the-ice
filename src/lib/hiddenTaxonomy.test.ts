import { describe, expect, it } from "vitest";
import { createHiddenTaxonomyMatcher } from "./hiddenTaxonomy";

const styleV1 = { _id: "style-v1", slug: "story", id: "story" };
const styleV2 = { _id: "style-v2", slug: "story", id: "story" };
const tone = { _id: "tone-1", slug: "playful", id: "playful" };
const map = (...docs: { _id: string; slug: string; id: string }[]) => {
  const result = new Map<string, typeof docs[number]>();
  for (const doc of docs) {
    result.set(doc._id, doc);
    result.set(doc.slug, doc);
  }
  return result;
};

describe("createHiddenTaxonomyMatcher", () => {
  it("hides every version of a hidden style or tone by slug", () => {
    const matches = createHiddenTaxonomyMatcher(["style-v1"], ["tone-1"], map(styleV1, styleV2), map(tone));
    expect(matches({ styleId: "style-v2" as never })).toBe(true);
    expect(matches({ styleSlug: "story" })).toBe(true);
    expect(matches({ style: "story" })).toBe(true);
    expect(matches({ toneSlug: "playful" })).toBe(true);
    expect(matches({ styleId: "other" as never, toneSlug: "calm" })).toBe(false);
  });

  it("keeps exact-id matching when the hidden version has no usable slug", () => {
    const matches = createHiddenTaxonomyMatcher(["style-retired"], [], map(styleV2), map());
    expect(matches({ styleId: "style-retired" as never })).toBe(true);
    expect(matches({ styleId: "style-v2" as never })).toBe(false);
  });
});
