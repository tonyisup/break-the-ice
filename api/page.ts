import fs from "node:fs";
import path from "node:path";
import type { VercelRequest, VercelResponse } from "./_lib/vercel.js";
import { api } from "../convex/_generated/api.js";
import { occasionSlugFromPath } from "../src/config/routeMetadata.js";
import { normalizePagePath, renderPageResponse, type OccasionLookup } from "./_pageMetadata.js";
import { convexClient, withTimeout } from "./_lib/convex.js";

let cachedIndexHtml: string | null = null;

const getIndexHtml = () => {
  cachedIndexHtml ??= fs.readFileSync(
    path.join(process.cwd(), "dist/index.html"),
    "utf8",
  );
  return cachedIndexHtml;
};

/** Looks up a published occasion's search title and description. */
const lookUpOccasion = async (slug: string): Promise<OccasionLookup> => {
  const convex = convexClient();
  if (!convex) return undefined;
  try {
    const occasion = await withTimeout(convex.query(api.core.occasions.getOccasion, { slug }));
    return occasion ? { title: occasion.seoTitle, description: occasion.seoDescription } : null;
  } catch (error) {
    console.error("Occasion lookup failed", error);
    return undefined;
  }
};

export default async function handler(
  request: VercelRequest,
  response: VercelResponse,
) {
  try {
    const pathname = normalizePagePath(request.query.path);
    const occasionSlug = occasionSlugFromPath(pathname);
    const occasion = occasionSlug ? await lookUpOccasion(occasionSlug) : undefined;
    const page = renderPageResponse(getIndexHtml(), pathname, occasion);

    response.setHeader("Content-Type", "text/html; charset=utf-8");
    response.setHeader("Cache-Control", "public, max-age=0, must-revalidate");
    return response.status(page.statusCode).send(page.html);
  } catch (error) {
    console.error(error);
    return response
      .status(500)
      .send(error instanceof Error ? error.message : "Unable to render page");
  }
}
