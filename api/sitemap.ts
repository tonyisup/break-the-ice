import type { VercelRequest, VercelResponse } from "./_lib/vercel.js";
import { api } from "../convex/_generated/api.js";
import { renderSitemap } from "./_sitemap.js";
import { convexClient, withTimeout } from "./_lib/convex.js";

// Served at /sitemap.xml (vercel.json). Occasion pages come from the database, so the
// sitemap is built per request and cached briefly at the edge.
export default async function handler(_request: VercelRequest, response: VercelResponse) {
  let slugs: string[] = [];
  let lookupFailed = false;
  try {
    const convex = convexClient();
    if (!convex) throw new Error("No Convex URL is configured");
    const occasions = await withTimeout(convex.query(api.core.occasions.listOccasions, {}));
    slugs = occasions.map((occasion) => occasion.slug);
  } catch (error) {
    // Still serve the fixed pages, but don't let the edge keep the short list.
    console.error("Occasion lookup for the sitemap failed", error);
    lookupFailed = true;
  }
  response.setHeader("Content-Type", "application/xml; charset=utf-8");
  response.setHeader(
    "Cache-Control",
    lookupFailed ? "public, max-age=0, must-revalidate" : "public, max-age=0, s-maxage=3600, stale-while-revalidate=86400",
  );
  return response.status(200).send(renderSitemap(slugs));
}
