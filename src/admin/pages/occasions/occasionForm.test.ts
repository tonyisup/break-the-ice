import { describe, expect, it } from "vitest";
import { ConvexError } from "convex/values";
import {
  EMPTY_PICKER_FILTERS,
  errorMessage,
  filterPickable,
  labelOptions,
  moveItem,
  sameCopy,
  slugify,
  type PickableQuestion,
} from "./occasionForm";

const question = (id: string, text: string, tone: string | null, topic: string | null = null): PickableQuestion => ({
  _id: id,
  text,
  totalLikes: 0,
  totalShows: 0,
  style: null,
  tone: tone ? { name: tone, color: "#000000" } : null,
  topic: topic ? { name: topic, color: "#000000" } : null,
});

describe("occasion form helpers", () => {
  it.each([
    ["Game Night", "game-night"],
    ["  Café & Crêpes!! ", "cafe-crepes"],
    ["New  Year's--Eve", "new-year-s-eve"],
    ["", ""],
  ])("slugify(%j) is %j", (name, slug) => {
    expect(slugify(name)).toBe(slug);
  });

  it("filters the picker by words, labels and whether a question is already in the deck", () => {
    const library = [
      question("a", "Would you rather fly or swim?", "Playful", "Travel"),
      question("b", "What would you cook for six?", "Cozy", "Food"),
      question("c", "Would you rather cook or clean?", "Playful", "Food"),
    ];
    const inDeck = new Set(["c"]);
    const ids = (filters: Partial<typeof EMPTY_PICKER_FILTERS>) =>
      filterPickable(library, { ...EMPTY_PICKER_FILTERS, ...filters }, inDeck).map((q) => q._id);

    expect(ids({})).toEqual(["a", "b"]);
    expect(ids({ hideAdded: false })).toEqual(["a", "b", "c"]);
    expect(ids({ search: "rather COOK", hideAdded: false })).toEqual(["c"]);
    expect(ids({ tone: "Playful", hideAdded: false })).toEqual(["a", "c"]);
    expect(ids({ topic: "Food" })).toEqual(["b"]);
    expect(labelOptions(library, "topic")).toEqual(["Food", "Travel"]);
  });

  it("moves a list item and leaves the ends alone", () => {
    expect(moveItem(["a", "b", "c"], 2, "up")).toEqual(["a", "c", "b"]);
    expect(moveItem(["a", "b", "c"], 0, "up")).toEqual(["a", "b", "c"]);
    expect(moveItem(["a", "b", "c"], 2, "down")).toEqual(["a", "b", "c"]);
  });

  it("compares copy field by field", () => {
    const copy = {
      slug: "a", name: "A", shortName: "A", tagline: "", seoTitle: "", seoDescription: "",
      heroHeading: "", heroCopy: "", accentColor: "#000000", icon: "sparkles", tips: ["x"],
    };
    expect(sameCopy(copy, { ...copy, tips: ["x"] })).toBe(true);
    expect(sameCopy(copy, { ...copy, tips: ["y"] })).toBe(false);
  });

  it("shows the server's own words for a refused change", () => {
    expect(errorMessage(new ConvexError("Add a tagline."), "fallback")).toBe("Add a tagline.");
    expect(errorMessage(new Error("[CONVEX] internal"), "fallback")).toBe("fallback");
  });
});
