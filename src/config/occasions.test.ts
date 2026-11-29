import { afterEach, describe, expect, it, vi } from "vitest";
import { JSDOM } from "jsdom";
import { getOccasionAppUrl, getOccasionPageUrl } from "./occasions";
import { occasionSlugFromPath } from "./routeMetadata";
import {
  STYLE_BRIEF_LINES,
  TONE_BRIEF_LINES,
  TOPIC_BRIEF_LINES,
} from "../../convex/data/briefLines";
import { OCCASION_SEEDS } from "../../convex/data/occasionSeeds";
import { occasionCopyErrors, occasionPublishBlockers } from "../../convex/lib/occasions";
import { renderPageResponse } from "../../api/_pageMetadata";
import { renderSitemap } from "../../api/_sitemap";
import { CONVEX_LOOKUP_TIMEOUT_MS, convexClient } from "../../api/_lib/convex";
import sitemapHandler from "../../api/sitemap";
import { ConvexHttpClient } from "convex/browser";

const indexHtml = `<!doctype html>
<html lang="en">
  <head>
    <title>Homepage title</title>
  </head>
  <body><div id="root"></div></body>
</html>`;

const parse = (html: string) => new JSDOM(html).window.document;

describe("occasion seeds", () => {
  it("gives every seeded occasion valid, publishable copy and one real filter to fill it from", () => {
    const slugs = new Set<string>();
    for (const seed of OCCASION_SEEDS) {
      expect(slugs.has(seed.slug), seed.slug).toBe(false);
      slugs.add(seed.slug);
      const { filters, ...copy } = seed;
      expect(occasionCopyErrors(copy), seed.slug).toEqual([]);
      expect(occasionPublishBlockers(copy, { publicQuestions: 1, publicSamples: 1 }), seed.slug).toEqual([]);

      const set = Object.entries(filters).filter(([, value]) => value);
      expect(set, seed.slug).toHaveLength(1);
      if (filters.style) expect(STYLE_BRIEF_LINES).toHaveProperty(filters.style);
      if (filters.tone) expect(TONE_BRIEF_LINES).toHaveProperty(filters.tone);
      if (filters.topic) expect(TOPIC_BRIEF_LINES).toHaveProperty(filters.topic);
    }
  });
});

describe("occasion URLs", () => {
  it("builds the page and deck links", () => {
    expect(getOccasionPageUrl({ slug: "first-date" })).toBe("/occasions/first-date");
    expect(getOccasionAppUrl({ slug: "first-date" })).toBe("/app?occasion=first-date");
  });

  it.each([
    ["/occasions/first-date", "first-date"],
    ["/occasions", null],
    ["/occasions/a/b", null],
    ["/app", null],
  ])("reads the occasion in %s", (path, slug) => {
    expect(occasionSlugFromPath(path)).toBe(slug);
  });
});

describe("occasion page metadata", () => {
  it("renders the /occasions index as a known page", () => {
    const response = renderPageResponse(indexHtml, "/occasions");
    expect(response.statusCode).toBe(200);
    const doc = parse(response.html);
    expect(doc.title).toContain("Occasion");
    expect(doc.querySelector('meta[name="robots"]')?.getAttribute("content")).toBe("index, follow");
  });

  it("uses a published occasion's own search title and description", () => {
    const response = renderPageResponse(indexHtml, "/occasions/dinner-party", {
      title: "Dinner Party Conversation Starters | Break the Ice(berg)",
      description: "Dinner party questions.",
    });
    expect(response.statusCode).toBe(200);
    const doc = parse(response.html);
    expect(doc.title).toBe("Dinner Party Conversation Starters | Break the Ice(berg)");
    expect(doc.querySelector('meta[name="description"]')?.getAttribute("content")).toBe("Dinner party questions.");
    expect(doc.querySelector('link[rel="canonical"]')?.getAttribute("href")).toBe(
      "https://breaktheiceberg.com/occasions/dinner-party",
    );
  });

  it("answers 404 for an occasion that isn't published", () => {
    const response = renderPageResponse(indexHtml, "/occasions/not-real", null);
    expect(response.statusCode).toBe(404);
    expect(parse(response.html).querySelector('meta[name="robots"]')?.getAttribute("content")).toBe(
      "noindex, nofollow",
    );
  });

  it("keeps an occasion page up, with generic metadata, when the lookup fails", () => {
    const response = renderPageResponse(indexHtml, "/occasions/dinner-party", undefined);
    expect(response.statusCode).toBe(200);
    const doc = parse(response.html);
    expect(doc.title).toBe("Conversation Starters by Occasion | Break the Ice(berg)");
    expect(doc.querySelector('meta[name="robots"]')?.getAttribute("content")).toBe("index, follow");
  });

  it("answers 404 for a deeper path under /occasions", () => {
    expect(renderPageResponse(indexHtml, "/occasions/a/b").statusCode).toBe(404);
  });
});

describe("sitemap", () => {
  it("lists the fixed pages with each published occasion after /occasions", () => {
    const doc = new JSDOM(renderSitemap(["first-date", "road-trip"]), { contentType: "text/xml" }).window.document;
    const locs = [...doc.querySelectorAll("loc")].map((loc) => loc.textContent);
    expect(locs).toEqual([
      "https://breaktheiceberg.com/",
      "https://breaktheiceberg.com/occasions",
      "https://breaktheiceberg.com/occasions/first-date",
      "https://breaktheiceberg.com/occasions/road-trip",
      "https://breaktheiceberg.com/about",
      "https://breaktheiceberg.com/contact",
      "https://breaktheiceberg.com/privacy",
      "https://breaktheiceberg.com/terms",
      "https://breaktheiceberg.com/cookies",
      "https://breaktheiceberg.com/data-retention",
    ]);
  });

  it("still lists the fixed pages when there are no occasions", () => {
    expect(renderSitemap([])).toContain("<loc>https://breaktheiceberg.com/about</loc>");
    expect(renderSitemap([])).not.toContain("/occasions/");
  });
});

describe("convexClient", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("is null when no deployment URL is set, so pages fall back to generic metadata", () => {
    vi.stubEnv("VITE_CONVEX_URL", "");
    vi.stubEnv("CONVEX_URL", "");
    vi.stubEnv("NEXT_PUBLIC_CONVEX_URL", "");
    expect(convexClient()).toBeNull();
  });

  it("uses the first deployment URL it finds", () => {
    vi.stubEnv("VITE_CONVEX_URL", "");
    vi.stubEnv("CONVEX_URL", "https://example-123.convex.cloud");
    vi.stubEnv("NEXT_PUBLIC_CONVEX_URL", "");
    expect(convexClient()?.url).toBe("https://example-123.convex.cloud");
  });
});

// Generated by /ship test coverage audit.
// Value: protects=/sitemap.xml still lists the fixed pages when the occasion lookup fails, without an hour of edge cache; fails_when=the catch or the no-cache header on failure is dropped; why_new=only renderSitemap was tested, not the handler; seam=none; no_claim=Vercel rewrite routing
describe("sitemap handler", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  const fakeResponse = () => {
    const headers: Record<string, string> = {};
    const response = {
      statusCode: 0,
      body: "",
      setHeader: (name: string, value: string) => { headers[name] = value; return response; },
      status: (code: number) => { response.statusCode = code; return response; },
      send: (body: string) => { response.body = body; return response; },
    };
    return { response, headers };
  };
  const run = async () => {
    const { response, headers } = fakeResponse();
    await sitemapHandler({} as never, response as never);
    return { ...response, headers };
  };

  it("serves the fixed pages, uncached, when the occasion lookup fails", async () => {
    vi.stubEnv("VITE_CONVEX_URL", "https://example-123.convex.cloud");
    vi.spyOn(ConvexHttpClient.prototype, "query").mockRejectedValue(new Error("offline"));
    vi.spyOn(console, "error").mockImplementation(() => {});
    const result = await run();
    expect(result.statusCode).toBe(200);
    expect(result.body).toContain("<loc>https://breaktheiceberg.com/about</loc>");
    expect(result.body).not.toContain("/occasions/");
    expect(result.headers["Cache-Control"]).toBe("public, max-age=0, must-revalidate");
  });

  // Value: protects=a stalled Convex call falls back to the fixed pages instead of hanging the sitemap; fails_when=the lookup has no timeout; why_new=only a rejected lookup was tested; seam=none; no_claim=Vercel's own function time limit
  it("falls back, uncached, when the occasion lookup stalls", async () => {
    vi.useFakeTimers();
    try {
      vi.stubEnv("VITE_CONVEX_URL", "https://example-123.convex.cloud");
      vi.spyOn(ConvexHttpClient.prototype, "query").mockReturnValue(new Promise(() => {}));
      vi.spyOn(console, "error").mockImplementation(() => {});
      const pending = run();
      await vi.advanceTimersByTimeAsync(CONVEX_LOOKUP_TIMEOUT_MS);
      const result = await pending;
      expect(result.statusCode).toBe(200);
      expect(result.body).toContain("<loc>https://breaktheiceberg.com/about</loc>");
      expect(result.headers["Cache-Control"]).toBe("public, max-age=0, must-revalidate");
    } finally {
      vi.useRealTimers();
    }
  });

  // Value: protects=a deployment missing its Convex URL never edge-caches a sitemap without occasion pages; fails_when=a null client is read as a successful empty lookup; why_new=untested; seam=none; no_claim=logging
  it("does not edge-cache the sitemap when no Convex URL is set", async () => {
    vi.stubEnv("VITE_CONVEX_URL", "");
    vi.stubEnv("CONVEX_URL", "");
    vi.stubEnv("NEXT_PUBLIC_CONVEX_URL", "");
    vi.spyOn(console, "error").mockImplementation(() => {});
    const result = await run();
    expect(result.headers["Cache-Control"]).toBe("public, max-age=0, must-revalidate");
  });
});
